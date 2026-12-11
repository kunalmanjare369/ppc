import { createClient } from "@/lib/supabase/server";
import { loadDemandData } from "@/lib/data";
import { RegularView } from "./RegularView";
import type { Po } from "../rnd/PoBox";
import type { Fg } from "../rnd/EbomUpload";
import type { PartLite } from "@/components/ChildPartsEditor";

export default async function Regular() {
  const sb = await createClient();
  const [d, pos, fgs, parts, bom] = await Promise.all([
    loadDemandData(),
    sb.from("customer_pos").select("id, customer_id, customer_part_no, po_no, po_date, rate, currency, stage, file_name, created_at").order("created_at", { ascending: false }),
    sb.from("products").select("id, code, name, customer, customer_part_no, dev_no, prod_no, ebom_ref").order("code"),
    sb.from("parts").select("code, name, supplier, uom").order("code").limit(100000),
    sb.from("bom").select("product_id").limit(100000),
  ]);
  const n = new Map<string, number>();
  (bom.data ?? []).forEach((b) => n.set(b.product_id, (n.get(b.product_id) ?? 0) + 1));
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Regular parts</h1>
        <p className="muted mt-1">Parts in the customer schedules that are already linked to our FG (not R&amp;D). They come here by themselves when you upload a schedule. Add each part&apos;s customer PO (PDF or screenshot), and its EBOM if the BOM is missing or wrong in our system.</p>
      </div>
      <RegularView
        data={d}
        pos={(pos.data ?? []) as Po[]}
        hasAi={!!process.env.GEMINI_API_KEY}
        fgs={((fgs.data ?? []) as Omit<Fg, "bom">[]).map((f) => ({ ...f, bom: n.get(f.id) ?? 0 }))}
        parts={(parts.data ?? []) as PartLite[]}
      />
    </div>
  );
}
