import { createClient } from "@/lib/supabase/server";
import { PartsByCompany, type Part, type Link } from "./PartsByCompany";

export default async function Companies() {
  const sb = await createClient();
  const [cust, links, prods, bom] = await Promise.all([
    sb.from("customers").select("id, name").order("name"),
    sb.from("customer_parts").select("customer_id, customer_part_no, product_id, description").not("product_id", "is", null),
    sb.from("products").select("id, code, name, customer, active, description, mfr_part_no, supplier, dev_no, prod_no, added_on").order("code"),
    sb.from("bom").select("product_id").limit(100000),
  ]);
  const n = new Map<string, number>();
  (bom.data ?? []).forEach((b) => n.set(b.product_id, (n.get(b.product_id) ?? 0) + 1));
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Parts by company</h1>
        <p className="muted mt-1">Every part we make, company-wise: their part no. = our part no., with name, description and manufacturer part no. A part you link anywhere shows here under that company.</p>
      </div>
      <PartsByCompany
        customers={cust.data ?? []}
        links={(links.data ?? []) as Link[]}
        parts={((prods.data ?? []) as Omit<Part, "bom">[]).map((p) => ({ ...p, bom: n.get(p.id) ?? 0 }))}
      />
    </div>
  );
}
