"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { writeBom, type BomIn } from "@/lib/bom-write";

export type PartEdit = {
  id: string; code: string; name: string; description: string; mfr_part_no: string; supplier: string;
  dev_no: string; prod_no: string; added_on: string;
  /** their part no.: customer_id is set when the row belongs to a customer; old = the part no. before editing */
  link: { customer_id: string; old: string | null; part_no: string; description: string } | null;
  /** the whole BOM as edited (rows with qty 0 are dropped); missing child parts are added */
  children: BomIn[];
};

// Excel copies text cells with a leading ' (e.g. 'RFG…): drop it
const clean = (s: string) => s.trim().replace(/^'+/, "").trim();
const t = (s: string) => clean(s) || null;

/** Save every value of a part, and rename / add / remove the customer's part no. linked to it. */
export async function editPart(x: PartEdit) {
  const sb = await createClient();
  const code = clean(x.code).toUpperCase();
  if (!code || !clean(x.name)) return { ok: false as const, error: "Our part no. and name are needed." };
  const { error } = await sb.from("products").update({
    code, name: clean(x.name), description: t(x.description), mfr_part_no: t(x.mfr_part_no), supplier: t(x.supplier),
    dev_no: t(x.dev_no), prod_no: t(x.prod_no), added_on: x.added_on || null,
  }).eq("id", x.id);
  if (error) return { ok: false as const, error: error.message.includes("duplicate") ? `Part no. ${code} is already used by another part.` : error.message };

  const kids = x.children.map((k) => ({ ...k, code: clean(k.code).toUpperCase(), name: clean(k.name), make: clean(k.make) })).filter((k) => k.code && k.qty > 0);
  const w = await writeBom(sb, x.id, kids);
  if (!w.ok) return { ok: false as const, error: w.error };

  const l = x.link;
  if (l) {
    const no = clean(l.part_no);
    if (l.old && l.old !== no) {
      // keep R&D history of the old row when the number is corrected
      const { data: old } = await sb.from("customer_parts").select("*").eq("customer_id", l.customer_id).eq("customer_part_no", l.old).maybeSingle();
      const { error: e1 } = await sb.from("customer_parts").delete().eq("customer_id", l.customer_id).eq("customer_part_no", l.old);
      if (e1) return { ok: false as const, error: e1.message };
      if (no) {
        const { error: e2 } = await sb.from("customer_parts").upsert({ ...(old ?? {}), customer_id: l.customer_id, customer_part_no: no, product_id: x.id, description: t(l.description) });
        if (e2) return { ok: false as const, error: e2.message };
      }
    } else if (no) {
      const { error: e3 } = await sb.from("customer_parts").upsert({ customer_id: l.customer_id, customer_part_no: no, product_id: x.id, description: t(l.description) });
      if (e3) return { ok: false as const, error: e3.message };
    }
  }
  revalidatePath("/", "layout");
  return { ok: true as const };
}

/**
 * Delete a part: its BOM and plan rows go with it; the customer's part no. stays (it shows as a new part again
 * if they still order it). A part with daily production is only made inactive, so production history stays.
 */
export async function deletePart(id: string) {
  const sb = await createClient();
  const { count } = await sb.from("daily_production").select("id", { count: "exact", head: true }).eq("product_id", id);
  if (count) {
    const { error } = await sb.from("products").update({ active: false }).eq("id", id);
    if (error) return { ok: false as const, error: error.message };
    revalidatePath("/", "layout");
    return { ok: true as const, inactive: true };
  }
  const { error } = await sb.from("products").delete().eq("id", id);
  if (error) return { ok: false as const, error: error.message };
  revalidatePath("/", "layout");
  return { ok: true as const, inactive: false };
}

/** RFG (development) → FG (mass production): the same part gets its FG code; the RFG code is kept as history. */
export async function moveToFg(id: string, newCode: string) {
  const sb = await createClient();
  const code = clean(newCode).toUpperCase();
  if (!/^FG/.test(code)) return { ok: false as const, error: "The new code must start with FG." };
  const { data: p } = await sb.from("products").select("code").eq("id", id).maybeSingle();
  if (!p) return { ok: false as const, error: "Part not found." };
  const { error } = await sb.from("products").update({
    code, rfg_code: clean(p.code).toUpperCase(), moved_to_fg_on: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }),
  }).eq("id", id);
  if (error) return { ok: false as const, error: error.message.includes("duplicate") ? `${code} is already used by another part.` : error.message };
  revalidatePath("/", "layout");
  return { ok: true as const, code };
}

/** FG (mass production) → back to RFG (development), with PPC's reason: same part, the FG code is kept as history. */
export async function moveToRfg(id: string, newCode: string, reason: string) {
  const sb = await createClient();
  const code = clean(newCode).toUpperCase();
  if (!/^RFG/.test(code)) return { ok: false as const, error: "The new code must start with RFG." };
  if (clean(reason).length < 3) return { ok: false as const, error: "Write the reason for moving back to RFG." };
  const { data: p } = await sb.from("products").select("code").eq("id", id).maybeSingle();
  if (!p) return { ok: false as const, error: "Part not found." };
  const { error } = await sb.from("products").update({
    code, fg_code: clean(p.code).toUpperCase(), back_to_rfg_reason: clean(reason),
    back_to_rfg_on: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }),
  }).eq("id", id);
  if (error) return { ok: false as const, error: error.message.includes("duplicate") ? `${code} is already used by another part.` : error.message };
  revalidatePath("/", "layout");
  return { ok: true as const, code };
}
