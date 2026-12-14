import { createClient } from "@/lib/supabase/server";
import { loadDemandData } from "@/lib/data";
import { latestDemand, partKey } from "@/lib/demand";
import { poRates } from "@/lib/price";
import { ProdPlanView, type PlanRec, type Prod, type Stock } from "./ProdPlanView";

export default async function ProductionPlan() {
  const sb = await createClient();
  const [data, { data: products }, { data: stock }, { data: plans }, { data: holidays }, poRate] = await Promise.all([
    loadDemandData(),
    sb.from("products").select("id, code, name, customer, pack_size, price").eq("active", true).order("code"),
    sb.from("fg_stock").select("product_id, kind, qty, as_on").in("kind", ["mfg", "mwip", "mwh", "mtr"]),
    sb.from("prod_plans").select("*"),
    sb.from("holidays").select("day, name").order("day"),
    poRates(sb),
  ]);
  // customer schedules per FG and month: the latest mail of each delivery location, all locations added up
  const link = new Map(data.links.map((l) => [l.customer_id + "|" + partKey(l.customer_part_no), l.product_id]));
  const demand: Record<string, Record<string, number>> = {};
  for (const d of latestDemand(data.schedules, data.lines)) {
    const id = link.get(d.customer_id + "|" + partKey(d.part));
    if (!id) continue;
    const m = (demand[id] ??= {});
    for (const [month, c] of d.cells) m[month] = (m[month] ?? 0) + c.qty;
  }
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Production planning</h1>
        <p className="muted mt-1">
          6 months ahead. Production of a month = its schedule + safety stock − opening stock, rounded up to the pack size; the month&apos;s closing stock opens the next.
          First opening stock = FG + WIP + warehouse + in transit (Monthly FG stock). Safety stock = safety days × next month&apos;s schedule per working day.
          Working days = days − Sundays − holidays. Yellow cells can be changed; Save keeps the plan.
        </p>
      </div>
      <ProdPlanView
        products={(products ?? []).map((p) => ({ ...p, price: p.price ?? poRate[p.id] ?? null })) as Prod[]}
        demand={demand}
        stock={(stock ?? []) as Stock[]}
        plans={(plans ?? []) as PlanRec[]}
        holidays={holidays ?? []}
      />
    </div>
  );
}
