import { createClient } from "@/lib/supabase/server";
import { PartsByCompany, type Part, type Link } from "./PartsByCompany";
import type { ChildRow, PartLite } from "@/components/ChildPartsEditor";

export default async function Companies() {
  const sb = await createClient();
  const [cust, links, prods, bom, parts] = await Promise.all([
    sb.from("customers").select("id, name").order("name"),
    sb.from("customer_parts").select("customer_id, customer_part_no, product_id, description").not("product_id", "is", null),
    sb.from("products").select("id, code, name, customer, active, description, mfr_part_no, supplier, dev_no, prod_no, added_on, rfg_code, moved_to_fg_on, fg_code, back_to_rfg_on, back_to_rfg_reason").order("code"),
    sb.from("bom").select("product_id, qty, parts(code, name, supplier, uom)").limit(100000),
    sb.from("parts").select("code, name, supplier, uom").order("code").limit(100000),
  ]);
  const n = new Map<string, number>();
  const bomOf: Record<string, ChildRow[]> = {};
  for (const b of (bom.data ?? []) as unknown as { product_id: string; qty: number; parts: PartLite | null }[]) {
    n.set(b.product_id, (n.get(b.product_id) ?? 0) + 1);
    if (b.parts) (bomOf[b.product_id] ??= []).push({ code: b.parts.code, name: b.parts.name, qty: String(b.qty), unit: b.parts.uom, make: b.parts.supplier ?? "" });
  }
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Parts by company</h1>
        <p className="muted mt-1">Every part we make, company-wise: their part no. = our part no., with name, description and manufacturer part no. A part you link anywhere shows here under that company.</p>
      </div>
      <PartsByCompany
        customers={cust.data ?? []}
        links={(links.data ?? []) as Link[]}
        bomOf={bomOf}
        childParts={(parts.data ?? []) as PartLite[]}
        parts={((prods.data ?? []) as Omit<Part, "bom">[]).map((p) => ({ ...p, bom: n.get(p.id) ?? 0 }))}
      />
    </div>
  );
}
