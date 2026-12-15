import { loadProdPlan } from "@/lib/data";
import { ProdPlanView } from "./ProdPlanView";

export default async function ProductionPlan() {
  const data = await loadProdPlan();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Production planning</h1>
        <p className="muted mt-1">
          Production = schedule of the month + safety stock − stock (FG + WIP + warehouse + in transit, from Monthly FG stock), rounded up to the pack size.
          Safety stock = safety days × next month&apos;s forecast per working day. Working days = days − Sundays − holidays. Yellow cells can be changed; Save keeps the plan of the month.
          Below: the same plan 6 months ahead.
        </p>
      </div>
      <ProdPlanView {...data} />
    </div>
  );
}
