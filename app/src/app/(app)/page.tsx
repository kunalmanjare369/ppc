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
  const today = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-slate-500">{today}</p>
          <h1 className="h1 mt-0.5">Dashboard</h1>
          <p className="muted mt-1">
            Latest plan <Link href={`/plans/${data.plan.id}`} className="font-medium text-brand-700 hover:text-brand-900">{data.plan.name}</Link>{" "}
            <span className="chip bg-brand-50 text-brand-700">{data.plan.status}</span>
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/daily" className="btn">Enter production</Link>
          <Link href="/today" className="btn-primary">Today&apos;s plan</Link>
        </div>
      </div>
      <Overview data={data} />
    </div>
  );
}
