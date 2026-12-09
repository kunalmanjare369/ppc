import Link from "next/link";
import { listPlans } from "@/lib/data";
import { createPlan } from "@/app/actions";
import { monthLabels } from "@/lib/engine";

export default async function Plans() {
  const plans = await listPlans();
  const now = new Date();
  const next = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
      <div className="space-y-3">
        <h1 className="h1">Plans</h1>
        <p className="muted">Each monthly S&amp;OP revision (e.g. &quot;Dec-26 Rev00&quot;) is a plan: sales plan → production plan → shifts & manpower → MRP.</p>
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <table className="grid-table w-full">
            <thead>
              <tr>
                <th className="text-left">Plan</th>
                <th>Horizon</th>
                <th>Working days</th>
                <th>Status</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((p) => {
                const m = monthLabels(p.start_month, p.working_days.length);
                return (
                  <tr key={p.id}>
                    <td>
                      <Link href={`/plans/${p.id}`} className="font-medium text-indigo-700 hover:underline">{p.name}</Link>
                    </td>
                    <td>{m[0]} – {m[m.length - 1]}</td>
                    <td>{p.working_days.join(" / ")}</td>
                    <td>{p.status}</td>
                    <td>{new Date(p.created_at).toLocaleDateString("en-IN")}</td>
                  </tr>
                );
              })}
              {!plans.length && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500">No plans yet. <Link href="/import" className="text-indigo-700">Import your Excel</Link> or create one.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      <form action={createPlan} className="card h-fit space-y-3">
        <h2 className="font-semibold">New empty plan</h2>
        <p className="muted">To build on last month instead, open that plan → Settings → New revision.</p>
        <input name="name" required placeholder="e.g. Jan-27 Rev00" className="input w-full" />
        <label className="block text-sm">First month<input name="start_month" type="month" required defaultValue={next} className="input mt-1 w-full" /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-sm">Months<input name="months" type="number" defaultValue={6} min={1} max={12} className="input mt-1 w-full" /></label>
          <label className="block text-sm">Working days<input name="wd" type="number" defaultValue={26} className="input mt-1 w-full" /></label>
        </div>
        <button className="btn-primary">Create plan</button>
      </form>
    </div>
  );
}
