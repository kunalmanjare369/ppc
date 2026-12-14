import { createClient } from "@/lib/supabase/server";
import { FgStockView, type Remark, type Row } from "./FgStockView";

export default async function FgStock() {
  const sb = await createClient();
  const [{ data: products }, { data: stock }, { data: remarks }, { data: links }, { data: pos }] = await Promise.all([
    sb.from("products").select("id, code, name, customer, price").eq("active", true).order("code"),
    sb.from("fg_stock").select("product_id, kind, qty, as_on"),
    sb.from("stock_remarks").select("code, remark, updated_at, kind, due_on, our_code").order("updated_at", { ascending: false }),
    sb.from("customer_parts").select("customer_id, customer_part_no, product_id").not("product_id", "is", null).limit(10000),
    sb.from("customer_pos").select("customer_id, customer_part_no, rate").not("rate", "is", null).order("created_at", { ascending: false }).limit(10000),
  ]);
  // the latest customer PO rate of each FG: the price when none is typed
  const rate = new Map<string, number>();
  for (const po of pos ?? []) if (!rate.has(po.customer_id + "|" + po.customer_part_no)) rate.set(po.customer_id + "|" + po.customer_part_no, Number(po.rate));
  const poRate: Record<string, number> = {};
  for (const l of links ?? []) { const r = rate.get(l.customer_id + "|" + l.customer_part_no); if (r != null && !(l.product_id! in poRate)) poRate[l.product_id!] = r; }
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">FG stock</h1>
        <p className="muted mt-1">FG: finished goods ready to dispatch. WIP: work in process, still in production (update from the assembly manager). Dispatched: total sent to customers this month (for the balance to dispatch). Type the qty, or paste the list from Excel.</p>
      </div>
      <FgStockView products={products ?? []} stock={(stock ?? []) as Row[]} remarks={(remarks ?? []) as Remark[]} poRate={poRate} />
    </div>
  );
}
