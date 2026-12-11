"use server";
import { PO_PROMPT } from "@/lib/po";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { latestDemand, partKey, type CustPart, type Schedule, type ScheduleLine } from "@/lib/demand";
import { ymOf } from "@/lib/mail-schedule";

type NewSchedule = {
  customer_id: string;
  received_on: string;
  subject: string;
  kind: "schedule" | "trial";
  lines: Omit<ScheduleLine, "schedule_id">[];
  links: { customer_part_no: string; product_id: string | null; description: string }[];
};

/** One uploaded mail / file: the schedule, its lines, and the part links confirmed in the preview. */
export async function saveSchedule(s: NewSchedule) {
  if (!s.customer_id || !s.lines.length) return { ok: false, error: "Nothing to save." };
  if (s.lines.some((l) => !l.location_id)) return { ok: false, error: "Choose a delivery location for every row." };
  const sb = await createClient();
  const { data, error } = await sb.from("schedules").insert({ customer_id: s.customer_id, received_on: s.received_on, subject: s.subject || null, kind: s.kind }).select("id").single();
  if (error) return { ok: false, error: error.message };
  const { error: e2 } = await sb.from("schedule_lines").upsert(s.lines.map((l) => ({ ...l, schedule_id: data.id })));
  if (e2) {
    await sb.from("schedules").delete().eq("id", data.id);
    return { ok: false, error: e2.message };
  }
  if (s.links.length) {
    const { error: e3 } = await sb.from("customer_parts").upsert(s.links.map((l) => ({ ...l, customer_id: s.customer_id })), { onConflict: "customer_id,customer_part_no" });
    if (e3) return { ok: false, error: e3.message };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Total demand of every linked FG (all customers, all locations) -> the plan's sales, for the months the schedules cover. */
export async function applyToPlan(planId: string) {
  const sb = await createClient();
  const [{ data: plan }, sch, lines, links, pp] = await Promise.all([
    sb.from("plans").select("start_month, working_days").eq("id", planId).single(),
    sb.from("schedules").select("*"),
    sb.from("schedule_lines").select("*").limit(100000),
    sb.from("customer_parts").select("*"),
    sb.from("plan_products").select("product_id, sales").eq("plan_id", planId),
  ]);
  if (!plan) return { ok: false, error: "Plan not found." };
  const n = plan.working_days.length;
  const start = ymOf(plan.start_month);
  const fg = new Map((links.data as CustPart[]).filter((l) => l.product_id).map((l) => [l.customer_id + "|" + partKey(l.customer_part_no), l.product_id!]));
  const sales = new Map((pp.data ?? []).map((r) => [r.product_id as string, [...(r.sales as number[])]]));
  const touched = new Map<string, Set<number>>();
  for (const d of latestDemand(sch.data as Schedule[], lines.data as ScheduleLine[])) {
    const id = fg.get(d.customer_id + "|" + partKey(d.part));
    if (!id) continue;
    for (const [month, c] of d.cells) {
      const i = ymOf(month) - start;
      if (i < 0 || i >= n) continue;
      const row = sales.get(id) ?? Array(n).fill(0);
      const t = touched.get(id) ?? new Set();
      if (!t.has(i)) row[i] = 0; // first schedule line for this FG and month replaces the old figure
      row[i] += c.qty;
      t.add(i);
      sales.set(id, row);
      touched.set(id, t);
    }
  }
  const rows = [...touched.keys()].map((product_id) => ({ plan_id: planId, product_id, sales: sales.get(product_id) }));
  if (!rows.length) return { ok: false, error: "No linked FG has a requirement inside this plan's months." };
  const { error } = await sb.from("plan_products").upsert(rows, { onConflict: "plan_id,product_id" });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/", "layout");
  return { ok: true, count: rows.length };
}

/** Screenshot / photo / PDF of a schedule -> the table as tab-separated text (Gemini reads it). */
export async function readScreenshot(form: FormData) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { ok: false, error: "Screenshot reading needs GEMINI_API_KEY in the server settings." };
  const file = form.get("file");
  if (!(file instanceof File)) return { ok: false, error: "No file." };
  const mode = form.get("mode");
  const prompt = mode === "po" ? PO_PROMPT : mode === "ebom"
    ? "This is an engineering bill of material / part list. Copy it top to bottom as plain text, one line per row, cells separated by a TAB character. " +
      "Include the header cells (Product, Model, Customer Name, Customer Part No., Development No, Production No, Document No., Revision, Date) as 'Label: value' cells, " +
      "then the table heading row and every table row exactly as written (S. No., description, manufacturer part no., make, SAP code, unit, norm, legend, remark). " +
      "Write a cell that has several lines on one line. Keep empty cells empty. Do not add or guess anything. Plain text only, no markdown."
    : "This is a customer delivery schedule (an e-mail, sheet or document). If you see mail header lines (From:, Sent:, Subject:), write them first, one per line, as written. " +
    "Then copy the FIRST table that has month columns, exactly: the heading row as written, then one line per row, cells separated by a TAB character. " +
    "Keep empty cells empty, write numbers without commas, keep words like Cutoff as written. Do not add, guess or total anything. Output plain text only, no markdown.";
  const body = JSON.stringify({
    contents: [{ parts: [{ inline_data: { mime_type: file.type || "image/png", data: Buffer.from(await file.arrayBuffer()).toString("base64") } }, { text: prompt }] }],
    generationConfig: { temperature: 0, ...(mode === "po" ? { responseMimeType: "application/json" } : {}) },
  });
  // Gemini answers 503 when busy: try again once, then the lite model
  let res!: Response;
  // a PO is one small page: the lite model reads it in ~1-2 s (flash takes 10-50 s), flash only when lite is busy
  const models = mode === "po" ? ["gemini-flash-lite-latest", "gemini-flash-lite-latest", "gemini-flash-latest"] : ["gemini-flash-latest", "gemini-flash-latest", "gemini-flash-lite-latest"];
  for (const model of models) {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, body });
    if (res.status !== 503 && res.status !== 429) break;
  }
  const j = await res.json().catch(() => null);
  if (!res.ok) return { ok: false, error: j?.error?.message ?? `Gemini error ${res.status}` };
  const text: string = (j?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
  return text.trim() ? { ok: true, text: text.replace(/^```\w*\n?|```$/g, "") } : { ok: false, error: "No table found in the picture." };
}
