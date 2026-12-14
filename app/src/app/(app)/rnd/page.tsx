import { createClient } from "@/lib/supabase/server";
import { loadDemandData } from "@/lib/data";
import { RndView, type Fg, type Removal } from "./RndView";
import type { Po } from "./PoBox";
import type { PartLite } from "../requirements/RequirementsView";

export default async function Rnd() {
  const sb = await createClient();
  const [d, fgs, parts, bom, pos, removals] = await Promise.all([
    loadDemandData(),
    sb.from("products").select("id, code, name, customer, customer_part_no, dev_no, prod_no, ebom_ref, model").order("code"),
    sb.from("parts").select("code, name, supplier, uom").order("code").limit(100000),
    sb.from("bom").select("product_id").limit(100000),
    sb.from("customer_pos").select("id, customer_id, customer_part_no, po_no, po_date, rate, currency, stage, file_name, created_at").order("created_at", { ascending: false }),
    sb.from("bom_removals").select("product_id, part_code, part_name, qty, reason, removed_on").order("created_at"),
  ]);
  const n = new Map<string, number>();
  (bom.data ?? []).forEach((b) => n.set(b.product_id, (n.get(b.product_id) ?? 0) + 1));
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">R&amp;D: new parts</h1>
        <p className="muted mt-1">Parts sent to R&amp;D, and their EBOM when it comes back. Upload the EBOM (Excel or PDF): our FG code, the child parts and the BOM are created and linked to the customer part no.</p>
      </div>
      <RndView
        data={d}
        fgs={((fgs.data ?? []) as Omit<Fg, "bom">[]).map((f) => ({ ...f, bom: n.get(f.id) ?? 0 }))}
        parts={(parts.data ?? []) as PartLite[]}
        hasAi={!!process.env.GEMINI_API_KEY}
        pos={(pos.data ?? []) as Po[]}
        removals={(removals.data ?? []) as Removal[]}
      />
    </div>
  );
}
