import Link from "next/link";
import { computePlan, pct, fmt1, type PlanData } from "@/lib/engine";
import { fmt, lakh } from "@/lib/format";
import { Icon } from "@/components/Nav";

type Tone = "bad" | "warn" | "ok";
const TONE: Record<Tone, [string, string]> = { bad: ["bg-red-50 text-red-700", "Action"], warn: ["bg-amber-50 text-amber-800", "Watch"], ok: ["bg-brand-50 text-brand-700", "OK"] };

// one colour per card: icon tile, highlighted bar, other bars (text stays neutral)
const ACCENT = {
  green: ["bg-brand-50 text-brand-700", "bg-brand-600", "bg-brand-200"],
  sky: ["bg-sky-50 text-sky-700", "bg-sky-600", "bg-sky-200"],
  violet: ["bg-violet-50 text-violet-700", "bg-violet-600", "bg-violet-200"],
  orange: ["bg-orange-50 text-orange-700", "bg-orange-500", "bg-orange-200"],
  rose: ["bg-rose-50 text-rose-700", "bg-rose-600", "bg-rose-200"],
  teal: ["bg-teal-50 text-teal-700", "bg-teal-600", "bg-teal-200"],
} as const;
type Accent = keyof typeof ACCENT;

/** 6 tiny bars, this month highlighted; hover shows month and value. */
function Spark({ values, labels, fmtV, dark, accent = "green" }: { values: number[]; labels: string[]; fmtV: (v: number) => string; dark?: boolean; accent?: Accent }) {
  const max = Math.max(1, ...values);
  return (
    <div className="flex h-10 items-end gap-[3px]" aria-hidden>
      {values.map((v, i) => (
        <div key={i} title={`${labels[i]}: ${fmtV(v)}`} className={`w-2 rounded-t-[3px] ${i === 0 ? (dark ? "bg-brand-300" : ACCENT[accent][1]) : dark ? "bg-white/20" : ACCENT[accent][2]}`} style={{ height: `${Math.max(6, (v / max) * 100)}%` }} />
      ))}
    </div>
  );
}

function Kpi({ label, value, sub, tone, spark, hero, icon, accent = "green" }: { label: string; value: string; sub?: string; tone?: Tone; spark?: React.ReactNode; hero?: boolean; icon: string; accent?: Accent }) {
  return (
    <div className={hero ? "relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-800 to-brand-950 p-5 text-white shadow-lg shadow-brand-900/20" : "card"}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${hero ? "bg-white/12 text-brand-200" : ACCENT[accent][0]}`}>
            <Icon name={icon} className="h-[18px] w-[18px]" />
          </span>
          <div className={`text-xs font-medium ${hero ? "text-white/70" : "text-slate-500"}`}>{label}</div>
        </div>
        {tone && <span className={`chip ${TONE[tone][0]}`}>{TONE[tone][1]}</span>}
      </div>
      <div className="mt-2 flex items-end justify-between gap-3">
        <div>
          <div className="text-[26px] font-bold leading-none tracking-tight tabular-nums">{value}</div>
          {sub && <div className={`mt-2 text-xs ${hero ? "text-white/65" : "text-slate-500"}`}>{sub}</div>}
        </div>
        {spark}
      </div>
    </div>
  );
}

/** Next month vs this month, as a small pill. */
function Delta({ a, b, hero }: { a: number; b: number | undefined; hero?: boolean }) {
  if (!a || b == null) return null;
  const d = (b - a) / a;
  const up = d >= 0;
  return (
    <span className={`ml-1 rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${hero ? "bg-white/15 text-white" : up ? "bg-brand-50 text-brand-700" : "bg-red-50 text-red-700"}`}>
      {up ? "▲" : "▼"} {Math.abs(d * 100).toFixed(0)}%
    </span>
  );
}

/** Grouped bars: customer sales plan vs our production plan, 6 months. */
function SalesProdChart({ months, sales, prod }: { months: string[]; sales: number[]; prod: number[] }) {
  const raw = Math.max(4, ...sales, ...prod); // ≥ 4 keeps an empty plan's axis at whole numbers
  const step = 10 ** Math.max(0, Math.floor(Math.log10(raw / 4)));
  const top = Math.ceil(raw / 4 / step) * step * 4;
  const ticks = [4, 3, 2, 1, 0].map((k) => (top * k) / 4);
  const series: [string, string, number[]][] = [["Sales plan", "bg-series-1", sales], ["Production plan", "bg-series-2", prod]];
  return (
    <div>
      <div className="mb-3 flex gap-4 text-xs text-slate-600">
        {series.map(([n, c]) => (
          <span key={n} className="flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-sm ${c}`} />{n}</span>
        ))}
      </div>
      <div className="grid grid-cols-[44px_1fr] gap-2">
        <div className="relative h-56 text-right text-[11px] tabular-nums text-slate-400">
          {ticks.map((t, i) => (
            <div key={i} className="absolute right-0 -translate-y-1/2" style={{ top: `${(i / 4) * 100}%` }}>{t >= 1000 ? `${(t / 1000).toFixed(t % 1000 ? 1 : 0)}k` : t}</div>
          ))}
        </div>
        <div className="relative h-56">
          {ticks.map((_, i) => (
            <div key={i} className={`absolute inset-x-0 border-t ${i === 4 ? "border-slate-300" : "border-dashed border-slate-200"}`} style={{ top: `${(i / 4) * 100}%` }} />
          ))}
          <div className="absolute inset-0 flex items-end justify-around">
            {months.map((m, i) => (
              <div key={m} className="group relative flex h-full items-end gap-[2px] px-2">
                {series.map(([n, c, v]) => (
                  <div key={n} className={`w-5 rounded-t-[4px] ${c} transition group-hover:opacity-90 sm:w-7`} style={{ height: `${(v[i] / top) * 100}%` }} />
                ))}
                <div className="pointer-events-none absolute -top-2 left-1/2 z-10 hidden -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] text-white shadow-lg group-hover:block">
                  <div className="font-semibold">{m}</div>
                  <div>Sales {fmt(sales[i])}</div>
                  <div>Production {fmt(prod[i])}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div />
        <div className="flex justify-around text-[11px] text-slate-500">{months.map((m) => <span key={m}>{m}</span>)}</div>
      </div>
    </div>
  );
}

export function Overview({ data }: { data: PlanData }) {
  const r = computePlan(data);
  const base = `/plans/${data.plan.id}`;
  const m0 = 0;
  const overloaded = r.lines.filter((l) => l.diff[m0] < 0).length;
  const shortParts = r.alerts.filter((a) => a.area === "Material").length;
  const mpNeed = r.manpower[m0];
  const avail = data.plan.available_manpower;
  const M = r.months;
  const overByMonth = M.map((_, i) => r.lines.filter((l) => l.diff[i] < 0).length);
  const loaded = r.lines.filter((l) => l.planQty.some((q) => q > 0));
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Kpi
          hero
          icon="production"
          label={`Production plan · ${M[0]}`}
          value={fmt(r.totals.production[0])}
          sub={`pcs · ${fmt(r.fg.filter((f) => f.net.orders[0] > 0).length)} FGs to build`}
          spark={<Spark dark values={r.totals.production} labels={M} fmtV={fmt} />}
        />
        <Kpi
          icon="sales"
          accent="sky"
          label={`Customer sales plan · ${M[0]}`}
          value={fmt(r.totals.sales[0])}
          sub={`next month ${fmt(r.totals.sales[1] ?? 0)}`}
          spark={<div className="flex flex-col items-end gap-1"><Delta a={r.totals.sales[0]} b={r.totals.sales[1]} /><Spark accent="sky" values={r.totals.sales} labels={M} fmtV={fmt} /></div>}
        />
        <Kpi
          icon="rupee"
          accent="violet"
          label={`Purchase value · ${M[0]}`}
          value={lakh(r.totals.purchaseValue[0])}
          sub={`RM stock now ${lakh(r.totals.openingRmValue)}`}
          spark={<Spark accent="violet" values={r.totals.purchaseValue} labels={M} fmtV={lakh} />}
        />
        <Kpi
          icon="gauge"
          accent="orange"
          label="Lines over capacity"
          value={`${overloaded} / ${r.lines.length}`}
          sub="lines this month"
          tone={overloaded ? "bad" : "ok"}
          spark={<Spark accent="orange" values={overByMonth} labels={M} fmtV={String} />}
        />
        <Kpi icon="alert" accent="rose" label="Material at risk" value={String(shortParts)} sub="child parts short this month" tone={shortParts ? "bad" : "ok"} />
        <Kpi
          icon="people"
          accent="teal"
          label="Manpower need"
          value={fmt1(mpNeed)}
          sub={`available ${avail} · gap ${fmt1(avail - mpNeed)}`}
          tone={avail && mpNeed > avail ? "warn" : "ok"}
          spark={<Spark accent="teal" values={r.manpower} labels={M} fmtV={fmt1} />}
        />
      </div>

      <section className="card">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Sales vs production plan</h2>
            <p className="text-xs text-slate-500">Pieces per month · production nets FG stock and safety stock</p>
          </div>
          <Link href={`${base}/sales`} className="text-sm font-medium text-brand-700 hover:text-brand-900">Open sales plan →</Link>
        </div>
        <SalesProdChart months={M} sales={r.totals.sales} prod={r.totals.production} />
      </section>

      <div className="grid gap-5 xl:grid-cols-[1.3fr_1fr]">
        <section className="card">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-base font-semibold">Line loading · {r.months[0]}</h2>
            <Link href={`${base}/capacity`} className="text-sm font-medium text-brand-700 hover:text-brand-900">Capacity & manpower →</Link>
          </div>
          <div className="space-y-3">
            {loaded.map((l) => {
              const u = l.utilisation[0] ?? (l.planQty[0] > 0 ? 9 : 0);
              const w = Math.min(100, u * 100);
              const color = u > 1 ? "bg-red-500" : u > 0.9 ? "bg-amber-500" : "bg-brand-500";
              return (
                <div key={l.line.id} className="grid grid-cols-[130px_1fr_150px] items-center gap-3 text-sm">
                  <div className="truncate" title={l.line.name}>{l.line.name}</div>
                  <div className="h-2.5 rounded-full bg-slate-100">
                    <div className={`h-2.5 rounded-full ${color}`} style={{ width: `${w}%` }} />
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
            <h2 className="text-base font-semibold">Action list</h2>
            <span className="chip bg-slate-100 text-slate-600">{r.alerts.length} items</span>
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
        <h2 className="mb-3 text-base font-semibold">6-month summary</h2>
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
