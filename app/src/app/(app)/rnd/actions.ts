"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { writeBom, type BomIn } from "@/lib/bom-write";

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

  const w = await writeBom(sb, id, x.lines);
  if (!w.ok) return fail({ message: w.error });

  if (x.link) {
    const { error } = await sb.from("customer_parts").upsert({ ...x.link, product_id: id });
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
