import Link from "next/link";
import { computePlan, pct, fmt1, type PlanData } from "@/lib/engine";
import { fmt, lakh } from "@/lib/format";

export function Overview({ data }: { data: PlanData }) {
  const r = computePlan(data);
  const base = `/plans/${data.plan.id}`;
  const m0 = 0;
  const overloaded = r.lines.filter((l) => l.diff[m0] < 0).length;
  const shortParts = r.alerts.filter((a) => a.area === "Material").length;
  const mpNeed = r.manpower[m0];
  const kpis: [string, string, string?, string?][] = [
    ["Sales plan " + r.months[0], fmt(r.totals.sales[0]) + " pcs", `next month ${fmt(r.totals.sales[1] ?? 0)}`],
    ["Production plan " + r.months[0], fmt(r.totals.production[0]) + " pcs", `${fmt(r.fg.filter((f) => f.net.orders[0] > 0).length)} FGs to build`],
    ["Lines over capacity", String(overloaded), `of ${r.lines.length} lines this month`, overloaded ? "red" : "green"],
    ["Material at risk", String(shortParts), "child parts short this month", shortParts ? "red" : "green"],
    ["Manpower need", fmt1(mpNeed), `available ${data.plan.available_manpower} · gap ${fmt1(data.plan.available_manpower - mpNeed)}`, mpNeed > data.plan.available_manpower ? "amber" : "green"],
    ["Purchase value " + r.months[0], lakh(r.totals.purchaseValue[0]), `RM stock now ${lakh(r.totals.openingRmValue)}`],
  ];
  const tone = { red: "border-l-red-500", amber: "border-l-amber-500", green: "border-l-emerald-500" } as Record<string, string>;
  const loaded = r.lines.filter((l) => l.planQty.some((q) => q > 0));
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        {kpis.map(([label, value, sub, t]) => (
          <div key={label} className={`card border-l-4 ${tone[t ?? ""] ?? "border-l-indigo-400"} p-3`}>
            <div className="text-xs text-slate-500">{label}</div>
            <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
            {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
          </div>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.3fr_1fr]">
        <section className="card">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="font-semibold">Line loading, {r.months[0]}</h2>
            <Link href={`${base}/capacity`} className="text-sm text-indigo-700">Capacity & manpower →</Link>
          </div>
          <div className="space-y-2">
            {loaded.map((l) => {
              const u = l.utilisation[0] ?? (l.planQty[0] > 0 ? 9 : 0);
              const w = Math.min(100, u * 100);
              const color = u > 1 ? "bg-red-500" : u > 0.9 ? "bg-amber-500" : "bg-emerald-500";
              return (
                <div key={l.line.id} className="grid grid-cols-[130px_1fr_150px] items-center gap-3 text-sm">
                  <div className="truncate" title={l.line.name}>{l.line.name}</div>
                  <div className="h-3 rounded bg-slate-100">
                    <div className={`h-3 rounded ${color}`} style={{ width: `${w}%` }} />
                  </div>
                  <div className="text-right tabular-nums text-slate-600">
                    {fmt(l.planQty[0])} / {fmt(l.capacity[0])} · <b className={u > 1 ? "text-red-700" : ""}>{pct(l.utilisation[0])}</b>
                  </div>
                </div>
              );
            })}
            {!loaded.length && <p className="muted">No production planned yet. Enter the sales plan first.</p>}
          </div>
          <p className="mt-3 text-xs text-slate-500">Load = production plan ÷ (per-shift capacity × planned shifts × working days).</p>
        </section>

        <section className="card">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="font-semibold">Action list</h2>
            <span className="text-xs text-slate-500">{r.alerts.length} items</span>
          </div>
          <ul className="max-h-80 space-y-1.5 overflow-auto text-sm">
            {r.alerts.slice(0, 60).map((a, i) => (
              <li key={i} className="flex gap-2">
                <span className={`chip shrink-0 ${a.level === "red" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}>{a.area}</span>
                {a.href ? (
                  <Link href={a.href.startsWith("/") ? a.href : `${base}/${a.href}`} className="hover:underline">
                    {a.text}
                  </Link>
                ) : (
                  a.text
                )}
              </li>
            ))}
            {!r.alerts.length && <li className="text-emerald-700">All clear: capacity, material and manpower are covered.</li>}
          </ul>
        </section>
      </div>

      <section className="card overflow-auto">
        <h2 className="mb-2 font-semibold">6-month summary</h2>
        <table className="grid-table">
          <thead>
            <tr>
              <th className="text-left">Measure</th>
              {r.months.map((m, i) => (
                <th key={m}>
                  {m} <span className="font-normal text-slate-500">({r.wd[i]}d)</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(
              [
                ["Sales plan (pcs)", r.totals.sales.map(fmt)],
                ["Production plan (pcs)", r.totals.production.map(fmt)],
                ["FG closing stock (pcs)", r.totals.fgClosing.map(fmt)],
                ["Manpower required", r.manpower.map(fmt1)],
                ["Lines over capacity", r.months.map((_, i) => String(r.lines.filter((l) => l.diff[i] < 0).length))],
                ["Purchase value", r.totals.purchaseValue.map(lakh)],
                ["RM closing stock value", r.totals.rmStockValue.map(lakh)],
              ] as [string, string[]][]
            ).map(([label, vals]) => (
              <tr key={label}>
                <td>{label}</td>
                {vals.map((v, i) => (
                  <td key={i} className="num">{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
