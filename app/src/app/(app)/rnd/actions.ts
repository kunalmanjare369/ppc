"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type EbomSave = {
  fg: { code: string; name: string; customer: string | null; customer_part_no: string | null; dev_no: string | null; prod_no: string | null; ebom_ref: string | null };
  /** FG already linked to this customer part (e.g. the RFG… code, now coming back as FG…) */
  linked_product_id: string | null;
  lines: { code: string; name: string; make: string; unit: string; qty: number }[];
  link: { customer_id: string; customer_part_no: string; description: string } | null;
};

/** R&D EBOM → our FG (new, or the linked one moved to its new code), missing child parts, the BOM, and the customer part link. */
export async function saveEbom(x: EbomSave) {
  const sb = await createClient();
  const fail = (e: { message: string } | null | undefined) => ({ ok: false as const, error: e?.message ?? "failed" });

  const { data: byCode } = await sb.from("products").select("id").eq("code", x.fg.code).maybeSingle();
  const id = byCode?.id ?? x.linked_product_id ?? crypto.randomUUID();
  const { error: e1 } = await sb.from("products").upsert({ id, ...x.fg, active: true });
  if (e1) return fail(e1);

  const codes = [...new Set(x.lines.map((l) => l.code))];
  const { data: have, error: e2 } = await sb.from("parts").select("id, code").in("code", codes);
  if (e2) return fail(e2);
  const partId = new Map((have ?? []).map((p) => [p.code, p.id as string]));
  const add = x.lines.filter((l, i, a) => !partId.has(l.code) && a.findIndex((y) => y.code === l.code) === i)
    .map((l) => ({ id: crypto.randomUUID(), code: l.code, name: l.name, supplier: l.make || null, uom: l.unit || "Nos" }));
  if (add.length) {
    const { error } = await sb.from("parts").insert(add);
    if (error) return fail(error);
    add.forEach((p) => partId.set(p.code, p.id));
  }

  // the EBOM is the whole BOM: replace what was there
  const { error: e3 } = await sb.from("bom").delete().eq("product_id", id);
  if (e3) return fail(e3);
  const qty = new Map<string, number>();
  x.lines.forEach((l) => qty.set(l.code, (qty.get(l.code) ?? 0) + l.qty));
  if (qty.size) {
    const { error } = await sb.from("bom").insert([...qty].map(([code, q]) => ({ product_id: id, part_id: partId.get(code)!, qty: q })));
    if (error) return fail(error);
  }

  if (x.link) {
    const { error } = await sb.from("customer_parts").upsert({ ...x.link, product_id: id });
    if (error) return fail(error);
  }
  revalidatePath("/", "layout");
  return { ok: true as const, id, newParts: add.length, bomLines: qty.size };
}
