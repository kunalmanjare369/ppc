import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { loadPlan, planForDate } from "@/lib/data";
import { adherence, computePlan, type DailyEntry } from "@/lib/engine";
import { TodayPlanner, type TodayProps } from "./TodayPlanner";

export default async function Today({ searchParams }: PageProps<"/today">) {
  const sp = await searchParams;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const tomorrow = new Date(Date.parse(today) + 864e5).toISOString().slice(0, 10);
  const cov = await planForDate(date);
  const header = (
    <div className="flex flex-wrap items-end gap-3">
      <div>
        <h1 className="h1">Today&apos;s plan &amp; shortage</h1>
        <p className="muted">
          {cov ? (
            <>Daily target from plan <Link className="text-indigo-700" href={`/plans/${cov.plan.id}`}>{cov.plan.name}</Link>, checked against child-part stock (MRP tab: Store + Line) and the crew on each line.</>
          ) : (
            "No plan covers this date. Create or roll forward a plan first."
          )}
        </p>
      </div>
      <form className="ml-auto flex items-center gap-2 print:hidden">
        <Link className={date === today ? "btn-primary" : "btn"} href="/today">Today</Link>
        <Link className={date === tomorrow ? "btn-primary" : "btn"} href={`/today?date=${tomorrow}`}>Tomorrow</Link>
        <input type="date" name="date" defaultValue={date} className="input" />
        <button className="btn">Go</button>
      </form>
    </div>
  );
  if (!cov) return <div className="space-y-4">{header}</div>;

  const sb = await createClient();
  const monthStart = date.slice(0, 8) + "01";
  const [data, { data: entries }, { data: saved }] = await Promise.all([
    loadPlan(cov.plan.id),
    sb.from("daily_production").select("prod_date,product_id,line_id,actual_qty,rejected_qty,downtime_min").gte("prod_date", monthStart).lte("prod_date", date).limit(20000),
    sb.from("day_plans").select("prod_date,data").lte("prod_date", date).order("prod_date", { ascending: false }).limit(1),
  ]);
  if (!data) return <div className="space-y-4">{header}</div>;
  const r = computePlan(data);
  const m = cov.mIdx;
  const wd = data.plan.working_days[m] ?? 26;
  const all = (entries ?? []) as DailyEntry[];
  const before = all.filter((e) => e.prod_date < date);
  const daysWorked = new Set(before.map((e) => e.prod_date)).size;
  const own = saved?.[0]?.prod_date === date ? saved[0].data : null;
  const prev = saved?.[0]?.data ?? null; // yesterday's crew and shifts are the best default for today

  const fgs: TodayProps["fgs"] = r.fg
    .map((f) => {
      const monthPlan = f.net.orders[m] ?? 0;
      const a = adherence(monthPlan, before.filter((e) => e.product_id === f.product.id), wd, daysWorked);
      const daily = (f.input.sales[m] ?? 0) / wd;
      return {
        id: f.product.id,
        code: f.product.code,
        name: f.product.name,
        customer: f.product.customer,
        lineId: f.product.line_id,
        target: a.requiredPerDay,
        // ponytail: cover = plan-time FG stock / daily sales; live FG stock would need dispatch entries
        cover: daily > 0 ? Math.round((f.totalStock / daily) * 10) / 10 : null,
        monthBalance: a.balance,
        actual: all.filter((e) => e.prod_date === date && e.product_id === f.product.id).reduce((s, e) => s + e.actual_qty, 0),
      };
    })
    .filter((f) => f.target > 0 || f.actual > 0);

  const used = new Set(data.bom.filter((b) => fgs.some((f) => f.id === b.product_id)).map((b) => b.part_id));
  const pp = new Map(data.planParts.map((x) => [x.part_id, x]));
  return (
    <div className="space-y-4">
      {header}
      <TodayPlanner
        date={date}
        planId={cov.plan.id}
        fgs={fgs}
        bom={data.bom.filter((b) => used.has(b.part_id) && fgs.some((f) => f.id === b.product_id))}
        parts={data.parts.filter((p) => used.has(p.id)).map((p) => ({ id: p.id, code: p.code, name: p.name, supplier: p.supplier, stock: (pp.get(p.id)?.store ?? 0) + (pp.get(p.id)?.line_stock ?? 0) }))}
        lines={r.lines.map((l) => ({ id: l.line.id, name: l.line.name, capPerShift: l.line.per_shift_capacity, menStd: l.line.man_per_shift, defShifts: Math.min(3, Math.ceil(l.shifts[m] ?? 0)) }))}
        saved={own}
        prev={prev}
      />
    </div>
  );
}
