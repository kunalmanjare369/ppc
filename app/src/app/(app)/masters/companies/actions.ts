"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type PartEdit = {
  id: string; code: string; name: string; description: string; mfr_part_no: string; supplier: string;
  dev_no: string; prod_no: string; added_on: string;
  /** their part no.: customer_id is set when the row belongs to a customer; old = the part no. before editing */
  link: { customer_id: string; old: string | null; part_no: string; description: string } | null;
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
