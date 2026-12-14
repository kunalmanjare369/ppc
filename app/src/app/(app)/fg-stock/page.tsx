import { createClient } from "@/lib/supabase/server";
import { FgStockView, type Remark, type Row } from "./FgStockView";

export default async function FgStock() {
  const sb = await createClient();
  const [{ data: products }, { data: stock }, { data: remarks }] = await Promise.all([
    sb.from("products").select("id, code, name, customer").eq("active", true).order("code"),
    sb.from("fg_stock").select("product_id, kind, qty, as_on"),
    sb.from("stock_remarks").select("code, remark, updated_at, kind, due_on, our_code").order("updated_at", { ascending: false }),
  ]);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">FG stock</h1>
        <p className="muted mt-1">FG: finished goods ready to dispatch. WIP: work in process, still in production (update from the assembly manager). Dispatched: total sent to customers this month (for the balance to dispatch). Type the qty, or paste the list from Excel.</p>
      </div>
      <FgStockView products={products ?? []} stock={(stock ?? []) as Row[]} remarks={(remarks ?? []) as Remark[]} />
    </div>
  );
}
