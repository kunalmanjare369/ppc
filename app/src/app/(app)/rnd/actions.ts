"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { writeBom, type BomIn } from "@/lib/bom-write";

export type EbomSave = {
  fg: { code: string; name: string; customer: string | null; customer_part_no: string | null; dev_no: string | null; prod_no: string | null; ebom_ref: string | null; model?: string | null };
  /** FG already linked to this customer part (e.g. the RFG… code, now coming back as FG…) */
  linked_product_id: string | null;
  lines: { code: string; name: string; make: string; unit: string; qty: number }[];
  link: { customer_id: string; customer_part_no: string; description: string } | null;
  /** child parts deleted from the EBOM before saving, each with its reason */
  removed?: { code: string; name: string; qty: number; reason: string }[];
};

/** R&D EBOM → our FG (new, or the linked one moved to its new code), missing child parts, the BOM, and the customer part link. */
export async function saveEbom(x: EbomSave) {
  const sb = await createClient();
  const fail = (e: { message: string } | null | undefined) => ({ ok: false as const, error: e?.message ?? "failed" });

  const { data: byCode } = await sb.from("products").select("id").eq("code", x.fg.code).maybeSingle();
  const id = byCode?.id ?? x.linked_product_id ?? crypto.randomUUID();
  const { error: e1 } = await sb.from("products").upsert({ id, ...x.fg, active: true });
  if (e1) return fail(e1);

  const w = await writeBom(sb, id, x.lines);
  if (!w.ok) return fail({ message: w.error });

  if (x.link) {
    const { error } = await sb.from("customer_parts").upsert({ ...x.link, product_id: id, ...(x.fg.model && { model: x.fg.model }) });
    if (error) return fail(error);
  }
  const gone = (x.removed ?? []).filter((r) => r.reason.trim());
  if (gone.length) {
    const { error } = await sb.from("bom_removals").insert(gone.map((r) => ({ product_id: id, part_code: r.code, part_name: r.name, qty: r.qty, reason: r.reason.trim(), ebom_ref: x.fg.ebom_ref, removed_on: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) })));
    if (error) return fail(error);
  }
  revalidatePath("/", "layout");
  return { ok: true as const, id, newParts: w.newParts, bomLines: w.bomLines };
}

/** Customer part no. = our part no. typed by hand (e.g. the number R&D mailed): link it, creating the FG if it is new. */
export async function linkByCode(x: { customer_id: string; customer_part_no: string; description: string; code: string; extra?: { name: string; description: string; mfr_part_no: string; supplier: string; added_on: string; children?: BomIn[] } }) {
  const sb = await createClient();
  const clean = (s: string) => s.trim().replace(/^'+/, "").trim(); // Excel's leading '
  const code = clean(x.code).toUpperCase();
  if (!code) return { ok: false as const, error: "Type our part no." };
  const { data: hit } = await sb.from("products").select("id, code").ilike("code", code.replace(/[%_\\]/g, "\\$&")).maybeSingle();
  let id = hit?.id as string | undefined;
  if (!id) {
    const { data: cust } = await sb.from("customers").select("name").eq("id", x.customer_id).maybeSingle();
    id = crypto.randomUUID();
    const e = x.extra;
    const { error } = await sb.from("products").insert({
      id, code, name: clean(e?.name ?? "") || x.description.trim() || code, customer: cust?.name ?? null, customer_part_no: x.customer_part_no, active: true,
      description: e?.description.trim() || x.description.trim() || null, mfr_part_no: clean(e?.mfr_part_no ?? "") || null, supplier: clean(e?.supplier ?? "") || null, ...(e?.added_on ? { added_on: e.added_on } : {}),
    });
    if (error) return { ok: false as const, error: error.message };
    // child parts R&D gave for it
    const kids = (e?.children ?? []).map((k) => ({ ...k, code: clean(k.code).toUpperCase(), name: clean(k.name), make: clean(k.make) })).filter((k) => k.code && k.qty > 0);
    if (kids.length) {
      const w = await writeBom(sb, id, kids);
      if (!w.ok) return { ok: false as const, error: w.error };
    }
  }
  const { error } = await sb.from("customer_parts").upsert({ customer_id: x.customer_id, customer_part_no: x.customer_part_no, description: x.description || null, product_id: id });
  if (error) return { ok: false as const, error: error.message };
  revalidatePath("/", "layout");
  return { ok: true as const, code: (hit?.code as string) ?? code, created: !hit };
}

/** A customer PO PDF for one customer part: the file is kept, the newest PO is the current price. */
export async function savePo(fd: FormData) {
  const file = fd.get("file");
  const s = (k: string) => String(fd.get(k) ?? "").trim();
  const customer_id = s("customer_id"), customer_part_no = s("customer_part_no"), po_no = s("po_no");
  if (!(file instanceof File) || !/pdf$|^image\/(png|jpe?g|webp)$/i.test(file.type || file.name)) return { ok: false as const, error: "Attach the PO as a PDF or a screenshot (PNG / JPG)." };
  if (file.size > 3.8e6) return { ok: false as const, error: "File is over 3.8 MB." };
  if (!customer_id || !customer_part_no || !po_no) return { ok: false as const, error: "Customer, customer part no. and PO no. are needed." };
  const rate = s("rate") === "" ? null : Number(s("rate").replace(/,/g, ""));
  if (rate != null && !Number.isFinite(rate)) return { ok: false as const, error: "Basic price must be a number." };
  const sb = await createClient();
  const path = `${customer_id}/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, "_")}`;
  const up = await sb.storage.from("po-files").upload(path, file, { contentType: file.type || "application/pdf" });
  if (up.error) return { ok: false as const, error: up.error.message };
  const { error } = await sb.from("customer_pos").insert({
    customer_id, customer_part_no, po_no, rate, po_date: s("po_date") || null,
    currency: s("currency") || "INR", stage: ["proto", "dev", "mass"].includes(s("stage")) ? s("stage") : "mass",
    file_path: path, file_name: file.name,
  });
  if (error) {
    await sb.storage.from("po-files").remove([path]);
    return { ok: false as const, error: error.message };
  }
  revalidatePath("/", "layout");
  return { ok: true as const };
}

/** Remove a PO uploaded by mistake (row and PDF). */
export async function deletePo(id: string) {
  const sb = await createClient();
  const { data } = await sb.from("customer_pos").delete().eq("id", id).select("file_path").maybeSingle();
  if (data?.file_path) await sb.storage.from("po-files").remove([data.file_path]);
  revalidatePath("/", "layout");
  return { ok: true as const };
}
