import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { listPlans, loadPlan } from "@/lib/data";
import { adherence, computePlan, pct, type DailyEntry } from "@/lib/engine";
import { fmt } from "@/lib/format";
import { DailyEntryForm } from "./DailyEntryForm";

export default async function Daily({ searchParams }: PageProps<"/daily">) {
  const sp = await searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const monthStart = date.slice(0, 8) + "01";
  const sb = await createClient();

  // Plan that covers this month: latest plan whose horizon includes it
  const plans = await listPlans();
  const covering = plans.find((p) => {
    const [y, m] = p.start_month.split("-").map(Number);
    const [dy, dm] = date.split("-").map(Number);
    const idx = (dy - y) * 12 + (dm - m);
    return idx >= 0 && idx < p.working_days.length;
  });
  const data = covering ? await loadPlan(covering.id) : null;
  const r = data ? computePlan(data) : null;
  const mIdx = covering ? (Number(date.slice(0, 4)) - Number(covering.start_month.slice(0, 4))) * 12 + Number(date.slice(5, 7)) - Number(covering.start_month.slice(5, 7)) : 0;

  const [{ data: lines }, { data: products }, { data: dayRows }, { data: monthRows }] = await Promise.all([
    sb.from("lines").select("id,name").order("sort").order("name"),
    sb.from("products").select("id,code,name,line_id").eq("active", true).order("code"),
    sb.from("daily_production").select("*").eq("prod_date", date).order("created_at"),
    sb.from("daily_production").select("prod_date,product_id,line_id,actual_qty,rejected_qty,downtime_min").gte("prod_date", monthStart).lte("prod_date", date).limit(20000),
  ]);
  const entries = (monthRows ?? []) as DailyEntry[];
  // ponytail: "days worked" = distinct dates with any entry this month; a holiday calendar would be more exact
  const daysWorked = new Set(entries.map((e) => e.prod_date)).size;
  const wd = covering?.working_days[mIdx] ?? 26;

  const report = (r?.fg ?? [])
    .map((f) => {
      const es = entries.filter((e) => e.product_id === f.product.id);
      return { f, plan: f.net.orders[mIdx] ?? 0, a: adherence(f.net.orders[mIdx] ?? 0, es, wd, daysWorked) };
    })
    .filter((x) => x.plan > 0 || x.a.actual > 0);
  const lineName = new Map((lines ?? []).map((l) => [l.id, l.name]));
  const down = new Map<string, number>();
  entries.forEach((e) => e.line_id && down.set(e.line_id, (down.get(e.line_id) ?? 0) + e.downtime_min));
  const totPlan = report.reduce((s, x) => s + x.plan, 0);
  const totAct = report.reduce((s, x) => s + x.a.actual, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="h1">Daily production · plan vs actual</h1>
          <p className="muted">
            {covering ? (
              <>Against plan <Link className="text-indigo-700" href={`/plans/${covering.id}`}>{covering.name}</Link> · {wd} working days · {daysWorked} days reported so far</>
            ) : (
              "No plan covers this month: actuals are recorded, but there is no target to compare against."
            )}
          </p>
        </div>
        <form className="ml-auto flex items-center gap-2">
          <input type="date" name="date" defaultValue={date} className="input" />
          <button className="btn">Go</button>
        </form>
      </div>

      <DailyEntryForm date={date} lines={lines ?? []} products={products ?? []} rows={dayRows ?? []} />

      <section className="space-y-2">
        <h2 className="font-semibold">
          Month to date ({date.slice(0, 7)}): {fmt(totAct)} of {fmt(totPlan)} pcs · {pct(totPlan ? totAct / totPlan : null)} of monthly plan
        </h2>
        <div className="overflow-auto rounded-lg border border-slate-200 bg-white" style={{ maxHeight: "60vh" }}>
          <table className="grid-table w-full">
            <thead>
              <tr>
                <th className="text-left">FG</th>
                <th className="text-left">Line</th>
                <th>Month plan</th>
                <th>Should be done (pro-rata)</th>
                <th>Actual MTD</th>
                <th>Adherence</th>
                <th>Balance</th>
                <th>Needed / day</th>
                <th>Rejected</th>
                <th>Rej. %</th>
              </tr>
            </thead>
            <tbody>
              {report.map(({ f, plan, a }) => (
                <tr key={f.product.id}>
                  <td title={f.product.name}>{f.product.code}</td>
                  <td>{lineName.get(f.product.line_id ?? "") ?? "–"}</td>
                  <td className="num">{fmt(plan)}</td>
                  <td className="num">{fmt(a.proRata)}</td>
                  <td className="num">{fmt(a.actual)}</td>
                  <td className={`num ${a.adherence == null ? "dim" : a.adherence < 0.9 ? "bad-bg" : a.adherence < 1 ? "warn-bg" : "good-bg"}`}>{pct(a.adherence)}</td>
                  <td className="num">{fmt(a.balance)}</td>
                  <td className="num out">{fmt(a.requiredPerDay)}</td>
                  <td className="num">{fmt(a.rejected)}</td>
                  <td className={`num ${a.rejectionRate > 0.02 ? "bad" : ""}`}>{(a.rejectionRate * 100).toFixed(1)}%</td>
                </tr>
              ))}
              {!report.length && (
                <tr>
                  <td colSpan={10} className="py-6 text-center text-slate-500">Nothing planned or produced this month yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {down.size > 0 && (
          <p className="text-sm text-slate-600">
            Downtime this month: {[...down].map(([l, m]) => `${lineName.get(l)} ${m} min`).join(" · ")}
          </p>
        )}
      </section>
    </div>
  );
}
