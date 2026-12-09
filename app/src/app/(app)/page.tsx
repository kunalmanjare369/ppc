import Link from "next/link";
import { latestPlanId, loadPlan } from "@/lib/data";
import { Overview } from "@/components/Overview";

export default async function Dashboard() {
  const id = await latestPlanId();
  const data = id ? await loadPlan(id) : null;
  if (!data)
    return (
      <div className="mx-auto max-w-xl space-y-4 pt-16 text-center">
        <h1 className="h1">Welcome to PPC Desk</h1>
        <p className="muted">Start by importing your current Excel workbooks (sales plan + MY-22 BOM/MRP), or create an empty plan.</p>
        <div className="flex justify-center gap-3">
          <Link href="/import" className="btn-primary">Import Excel</Link>
          <Link href="/plans" className="btn">Create a plan</Link>
        </div>
      </div>
    );
  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between">
        <div>
          <h1 className="h1">Dashboard</h1>
          <p className="muted">
            Latest plan: <Link href={`/plans/${data.plan.id}`} className="text-indigo-700">{data.plan.name}</Link> · {data.plan.status}
          </p>
        </div>
        <Link href="/daily" className="btn">Enter today&apos;s production</Link>
      </div>
      <Overview data={data} />
    </div>
  );
}
