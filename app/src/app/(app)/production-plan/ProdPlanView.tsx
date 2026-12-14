"use client";
import { Fragment, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { deleteRows, saveRows } from "@/app/actions";
import { fmt, money } from "@/lib/format";
import { addMonths, planMonths, workDays, type MonthOut } from "@/lib/prodplan";

export type Prod = { id: string; code: string; name: string; customer: string | null; pack_size: number | null; price: number | null };
export type Stock = { product_id: string; kind: "mfg" | "mwip" | "mwh" | "mtr"; qty: number; as_on: string };
/** typed by the PPC head: safety days of the FG, schedule per month */
type Change = { sd?: number; q?: Record<string, number> };
export type PlanRec = { month: string; working_days: number; next_working_days: number; safety_days: number; rest_days: number | null; changes: Record<string, Change>; result: Record<string, number>; updated_at: string };
type Holiday = { day: string; name: string };
type Props = { products: Prod[]; demand: Record<string, Record<string, number>>; stock: Stock[]; plans: PlanRec[]; holidays: Holiday[] };

const N = 6; // months planned
const label = (m: string) => new Date(m + "T00:00:00Z").toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }).replace(" ", "-");
const dmy = (d: string) => d.split("-").reverse().join(".");
const dayLabel = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "2-digit", month: "short", weekday: "short", timeZone: "UTC" });
const thisMonth = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7) + "-01";

export function ProdPlanView(props: Props) {
  // the monthly stock decides the first month: a stock of the ~1st plans from that month, of the ~20th from the next one
  const asOn = props.stock.map((s) => s.as_on).sort().at(-1) ?? null;
  const stockMonth = asOn ? asOn.slice(0, 8) + "01" : null;
  const def = asOn ? (Number(asOn.slice(8)) < 15 ? stockMonth! : addMonths(stockMonth!, 1)) : thisMonth();
  const [month, setMonth] = useState(def);
  const base = stockMonth ?? thisMonth();
  const months = [...new Set([addMonths(base, -1), base, addMonths(base, 1), addMonths(base, 2), def, ...props.plans.map((p) => p.month)])].sort();
  return <Planner key={month} {...props} month={month} months={months} onMonth={setMonth} asOn={asOn} stockMonth={stockMonth} />;
}

function Planner({ products, demand, stock, plans, holidays, month, months, onMonth, asOn, stockMonth }: Props & { month: string; months: string[]; onMonth: (m: string) => void; asOn: string | null; stockMonth: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const saved = plans.find((p) => p.month === month);
  const mode = !stockMonth ? "none" : month === stockMonth ? "start" : month === addMonths(stockMonth, 1) ? "next" : "other";
  const hol = new Set(holidays.map((h) => h.day));
  const ms = Array.from({ length: N + 1 }, (_, i) => addMonths(month, i)); // N months + the one after (its schedule = safety stock of month N)
  const wds = ms.map((m) => workDays(m, 1, hol));
  const [sd, setSd] = useState(String(saved?.safety_days ?? 10));
  const [rest, setRest] = useState(String(saved?.rest_days ?? (mode === "next" ? workDays(stockMonth!, Number(asOn!.slice(8)) + 1, hol) : 0)));
  const [changes, setChanges] = useState<Record<string, Change>>(saved?.changes ?? {});
  const [cust, setCust] = useState("");
  const [q, setQ] = useState("");
  const [onlyProd, setOnlyProd] = useState(false);
  const [msg, setMsg] = useState("");

  // opening stock per FG: FG + WIP + warehouse + in transit
  const st = new Map<string, { fg: number; wip: number; wh: number; tr: number }>();
  for (const s of stock) {
    const x = st.get(s.product_id) ?? { fg: 0, wip: 0, wh: 0, tr: 0 };
    x[({ mfg: "fg", mwip: "wip", mwh: "wh", mtr: "tr" } as const)[s.kind]] += Number(s.qty);
    st.set(s.product_id, x);
  }
  // planning from a ~20th stock: what is still made and dispatched in the stock's month (pro rata by working days left)
  const prev = stockMonth ? plans.find((p) => p.month === stockMonth) : undefined;
  const wdS = stockMonth ? workDays(stockMonth, 1, hol) : 0;
  const restN = Number(rest) || 0;
  const carryOf = (id: string) => {
    if (mode !== "next" || !wdS) return 0;
    const dispLeft = ((prev?.changes[id]?.q?.[stockMonth!] ?? demand[id]?.[stockMonth!] ?? 0) * restN) / wdS;
    const prodLeft = prev?.result[id] != null ? (prev.result[id] * restN) / wdS : dispLeft; // no saved plan: production keeps pace with dispatch
    return Math.round(prodLeft - dispLeft);
  };

  const rows = products
    .map((p) => {
      const c = changes[p.id] ?? {};
      const base = ms.map((m) => demand[p.id]?.[m] ?? 0);
      const sched = ms.map((m, i) => c.q?.[m] ?? base[i]);
      const s = st.get(p.id) ?? { fg: 0, wip: 0, wh: 0, tr: 0 };
      const stockQty = s.fg + s.wip + s.wh + s.tr;
      const sdv = c.sd ?? (Number(sd) || 0);
      const carry = carryOf(p.id);
      const out: MonthOut[] = planMonths({ sched, wd: wds, sd: sdv, stock: stockQty, pack: p.pack_size || 1, carry });
      return { p, c, base, sched, sdv, s, stockQty, carry, out };
    })
    .filter((r) => r.sched.some((x) => x) || r.stockQty);
  const customers = [...new Set(rows.map((r) => r.p.customer ?? "—"))].sort();
  const shown = rows
    .filter((r) => (!cust || (r.p.customer ?? "—") === cust) && (!q || `${r.p.code} ${r.p.name}`.toLowerCase().includes(q.toLowerCase())) && (!onlyProd || r.out.some((o) => o.prod > 0)))
    .sort((a, b) => (a.p.customer ?? "—").localeCompare(b.p.customer ?? "—") || b.out[0].prod - a.out[0].prod || a.p.code.localeCompare(b.p.code));
  type R = (typeof rows)[number];
  const sum = (list: R[], f: (r: R) => number) => list.reduce((a, r) => a + f(r), 0);
  const val = (r: R, k: number) => r.out[k].prod * (r.p.price ?? 0);

  const setSd1 = (id: string, v: number | undefined) =>
    setChanges((all) => {
      const c = { ...all[id] };
      if (v === undefined) delete c.sd; else c.sd = v;
      const n = { ...all, [id]: c };
      if (c.sd === undefined && !Object.keys(c.q ?? {}).length) delete n[id];
      return n;
    });
  const setQty = (id: string, m: string, v: number | undefined) =>
    setChanges((all) => {
      const qq = { ...all[id]?.q };
      if (v === undefined) delete qq[m]; else qq[m] = v;
      const c: Change = { ...all[id], q: qq };
      if (!Object.keys(qq).length) delete c.q;
      const n = { ...all, [id]: c };
      if (c.sd === undefined && !c.q) delete n[id];
      return n;
    });

  const record = { month, working_days: wds[0], next_working_days: wds[1], safety_days: Number(sd) || 0, rest_days: mode === "next" ? restN : null, changes };
  const dirty = !saved || JSON.stringify([record.safety_days, record.rest_days, changes]) !== JSON.stringify([Number(saved.safety_days), saved.rest_days, saved.changes]);
  const save = () =>
    start(async () => {
      const r = await saveRows("prod_plans", [{ ...record, result: Object.fromEntries(rows.map((x) => [x.p.id, x.out[0].prod])), updated_at: new Date().toISOString() }]);
      setMsg(r.ok ? `Plan from ${label(month)} saved.` : "Error: " + r.error);
      if (r.ok) router.refresh();
    });

  // holidays: added / removed straight away (they count for every plan)
  const [hDay, setHDay] = useState("");
  const [hName, setHName] = useState("");
  const addHoliday = () =>
    start(async () => {
      const r = await saveRows("holidays", [{ day: hDay, name: hName.trim() || "Holiday" }]);
      setMsg(r.ok ? `Holiday ${dmy(hDay)} added.` : "Error: " + r.error);
      if (r.ok) { setHDay(""); setHName(""); router.refresh(); }
    });
  const removeHoliday = (h: Holiday) =>
    start(async () => {
      const r = await deleteRows("holidays", [{ day: h.day }]);
      setMsg(r.ok ? `Holiday ${dmy(h.day)} (${h.name}) removed.` : "Error: " + r.error);
      if (r.ok) router.refresh();
    });

  const download = async () => {
    const { default: ExcelJS } = await import("exceljs");
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(`Plan ${label(month)}`);
    ws.addRow([`Production plan ${label(month)} to ${label(ms[N - 1])}`, "", `Safety days ${sd}`, "", asOn ? `Stock as on ${dmy(asOn)}` : "No monthly stock"]).font = { bold: true };
    ws.addRow(["", "", "", "", "Working days", ...ms.slice(0, N).flatMap((m, i) => [`${label(m)}: ${wds[i]}`, "", ""])]);
    const h = ws.addRow(["Customer", "FG code", "Name", "Safety days", "Opening stock", ...ms.slice(0, N).flatMap((m) => [`${label(m)} schedule`, `${label(m)} production`, `${label(m)} closing`]), "Price ₹", `${label(month)} value ₹`]);
    h.font = { bold: true, color: { argb: "FFFFFFFF" } };
    h.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF14532D" } }));
    for (const r of shown) ws.addRow([r.p.customer ?? "", r.p.code, r.p.name, r.sdv, r.stockQty + r.carry, ...r.out.flatMap((o, k) => [r.sched[k], o.prod, o.closing]), r.p.price ?? "", r.p.price != null ? val(r, 0) : ""]);
    ws.addRow(["Total", "", "", "", sum(shown, (r) => r.stockQty + r.carry), ...ms.slice(0, N).flatMap((_, k) => [sum(shown, (r) => r.sched[k]), sum(shown, (r) => r.out[k].prod), sum(shown, (r) => r.out[k].closing)]), "", sum(shown, (r) => val(r, 0))]).font = { bold: true };
    ws.columns.forEach((c, i) => (c.width = i === 2 ? 34 : i < 2 ? 18 : 12));
    ws.views = [{ state: "frozen", ySplit: 3, xSplit: 2 }];
    const url = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()]));
    Object.assign(document.createElement("a"), { href: url, download: `Production plan ${label(month)}.xlsx` }).click();
    URL.revokeObjectURL(url);
  };

  const groups = customers.filter((c) => shown.some((r) => (r.p.customer ?? "—") === c));
  const nChanged = Object.keys(changes).length;

  return (
    <div className="space-y-4">
      {/* settings */}
      <div className="card flex flex-wrap items-end gap-x-5 gap-y-3 p-4">
        <label className="text-xs font-semibold text-slate-500">
          Plan from
          <select className="input mt-1 block w-32 font-semibold text-slate-900" value={month} onChange={(e) => onMonth(e.target.value)}>
            {months.map((m) => <option key={m} value={m}>{label(m)}{plans.some((p) => p.month === m) ? " ✓" : ""}</option>)}
          </select>
        </label>
        <div className="text-xs font-semibold text-slate-500">
          Horizon
          <div className="mt-1 rounded-lg bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-700">{label(month)} → {label(ms[N - 1])} · {N} months</div>
        </div>
        <Setting label="Safety days (all FGs)" value={sd} onChange={setSd} strong />
        {mode === "next" && <Setting label={`Working days left in ${label(stockMonth!)}`} value={rest} onChange={setRest} />}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500">
            {saved ? `Saved ${new Date(saved.updated_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}` : "Not saved yet"}
            {saved && dirty ? " · changed" : ""}
          </span>
          <button type="button" className="btn" onClick={download}>⬇ Excel</button>
          <button type="button" className="btn-primary" disabled={pending || !dirty} onClick={save}>{pending ? "Saving…" : "Save plan"}</button>
        </div>
      </div>

      {/* working days: Sundays and holidays off */}
      <div className="card p-4">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold text-slate-900">Working days <span className="text-sm font-normal text-slate-500">· days − Sundays − holidays</span></h2>
          {msg && <span className="text-sm font-medium text-emerald-700">{msg}</span>}
        </div>
        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {ms.slice(0, N).map((m, i) => {
            const [y, mm] = m.split("-").map(Number);
            const days = new Date(Date.UTC(y, mm, 0)).getUTCDate();
            const sun = days - workDays(m);
            const hs = holidays.filter((h) => h.day.slice(0, 7) === m.slice(0, 7));
            const offOnWork = hs.filter((h) => new Date(h.day + "T00:00:00Z").getUTCDay() !== 0).length;
            return (
              <div key={m} className={`rounded-xl p-3 ring-1 ${i === 0 ? "bg-brand-50 ring-brand-200" : "bg-slate-50 ring-slate-200"}`}>
                <div className="text-xs font-bold uppercase tracking-wide text-slate-500">{label(m)}</div>
                <div className="text-2xl font-bold tabular-nums text-slate-900">{wds[i]} <span className="text-xs font-medium text-slate-500">days</span></div>
                <div className="text-[11px] text-slate-500">{days} − {sun} Sun − {offOnWork} holiday{offOnWork === 1 ? "" : "s"}</div>
                <div className="mt-2 space-y-1">
                  {hs.map((h) => (
                    <div key={h.day} className="flex items-center justify-between gap-1 rounded-md bg-white px-2 py-1 text-[11px] ring-1 ring-slate-200">
                      <span><b className="tabular-nums">{dayLabel(h.day)}</b> · {h.name}</span>
                      <button type="button" className="text-slate-400 hover:text-rose-600" title="Remove this holiday" disabled={pending} onClick={() => removeHoliday(h)}>✕</button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-xs font-semibold text-slate-500">Add holiday</span>
          <input type="date" className="input w-40" value={hDay} min={month} onChange={(e) => setHDay(e.target.value)} />
          <input className="input w-56" placeholder="Name, e.g. Holi / Diwali / plant shutdown" value={hName} onChange={(e) => setHName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && hDay) addHoliday(); }} />
          <button type="button" className="btn" disabled={pending || !hDay} onClick={addHoliday}>+ Add</button>
          <span className="text-xs text-slate-400">Festivals that follow the moon (Holi, Eid, Diwali …) and plant shutdowns: add them from the company holiday list.</span>
        </div>
      </div>

      {/* where the stock comes from */}
      {mode === "none" && <Note tone="amber">⚠ No Monthly FG stock uploaded: opening stock is counted as 0. <Link className="underline" href="/fg-stock/monthly">Upload it</Link>.</Note>}
      {mode === "start" && <Note tone="sky">Opening stock = stock as on <b>{dmy(asOn!)}</b> (Monthly FG stock). Each month&apos;s closing stock opens the next month.</Note>}
      {mode === "next" && (
        <Note tone="sky">
          Stock as on <b>{dmy(asOn!)}</b>: opening stock of {label(month)} = stock + production still to make − schedule still to dispatch in {label(stockMonth!)} ({restN} of {wdS} working days left
          {prev ? `, production from the saved ${label(stockMonth!)} plan` : `; no saved ${label(stockMonth!)} plan, so production is taken to keep pace with dispatch`}).
        </Note>
      )}
      {mode === "other" && <Note tone="amber">⚠ The stock is as on <b>{dmy(asOn!)}</b>, not for {label(month)}: it is used as the opening stock of {label(month)} anyway. Check it.</Note>}

      {/* production per month */}
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {ms.slice(0, N).map((m, k) => {
          const prod = sum(rows, (r) => r.out[k].prod);
          return (
            <div key={m} className={`card p-4 ${k === 0 ? "bg-brand-800 text-white" : ""}`}>
              <div className={`text-xs font-semibold uppercase tracking-wide ${k === 0 ? "text-white/70" : "text-slate-500"}`}>Production {label(m)}</div>
              <div className="mt-1 text-2xl font-bold tabular-nums">{fmt(prod)}</div>
              <div className={`text-xs ${k === 0 ? "text-white/70" : "text-slate-500"}`}>
                {fmt(Math.ceil(prod / (wds[k] || 1)))} / day · sched {fmt(sum(rows, (r) => r.sched[k]))}
              </div>
              <div className={`text-xs font-semibold ${k === 0 ? "text-white" : "text-slate-700"}`}>{money(sum(rows, (r) => val(r, k)))}</div>
            </div>
          );
        })}
      </div>

      {/* table: per FG, per month schedule (editable) / production / closing */}
      <div className="card p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <select className="input w-48" value={cust} onChange={(e) => setCust(e.target.value)}>
            <option value="">All customers ({rows.length} FGs)</option>
            {customers.map((c) => <option key={c} value={c}>{c} ({rows.filter((r) => (r.p.customer ?? "—") === c).length})</option>)}
          </select>
          <input className="input w-56" placeholder="Search FG code / name" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="flex items-center gap-1.5 text-sm text-slate-600"><input type="checkbox" checked={onlyProd} onChange={(e) => setOnlyProd(e.target.checked)} /> Only FGs to produce</label>
          {nChanged > 0 && <span className="chip bg-amber-100 text-amber-800">✎ {nChanged} FG{nChanged > 1 ? "s" : ""} changed by hand</span>}
          <span className="ml-auto text-xs text-slate-500">Each month: <span className="rounded bg-amber-50 px-1 text-slate-700">schedule</span> · <b className="text-emerald-800">production</b> · <span className="text-slate-400">closing</span></span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-right text-[11px] uppercase tracking-wide text-slate-500">
                <th className="sticky left-0 z-10 bg-white py-2 pr-3 text-left">FG</th>
                <th className="px-2">Safety<div className="normal-case">days</div></th>
                <th className="px-2">Opening<div className="normal-case">stock</div></th>
                {ms.slice(0, N).map((m, k) => (
                  <th key={m} className={`px-2 ${k % 2 ? "" : "bg-slate-50"}`}>{label(m)}<div className="font-normal normal-case">{wds[k]} days</div></th>
                ))}
                <th className="px-2">Value ₹<div className="normal-case">{label(month)}</div></th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => {
                const list = shown.filter((r) => (r.p.customer ?? "—") === g);
                return (
                  <Fragment key={g}>
                    <tr className="border-t border-slate-200 bg-slate-100/70">
                      <td className="sticky left-0 z-10 bg-slate-100 py-1.5 pr-3 text-xs font-bold uppercase tracking-wide text-slate-700">{g} <span className="font-normal normal-case text-slate-400">· {list.length} FGs</span></td>
                      <td />
                      <td className="px-2 text-right text-xs font-semibold tabular-nums text-slate-600">{fmt(sum(list, (r) => r.stockQty + r.carry))}</td>
                      {ms.slice(0, N).map((m, k) => (
                        <td key={m} className="px-2 text-right text-xs font-bold tabular-nums text-emerald-900">{fmt(sum(list, (r) => r.out[k].prod))}</td>
                      ))}
                      <td className="px-2 text-right text-xs font-semibold tabular-nums text-slate-600">{money(sum(list, (r) => val(r, 0)))}</td>
                    </tr>
                    {list.map((r) => (
                      <tr key={r.p.id} className="border-t border-slate-100 align-top hover:bg-slate-50/60">
                        <td className="sticky left-0 z-10 bg-white py-2 pr-3">
                          <div className="font-mono text-xs font-semibold text-slate-900">{r.p.code}</div>
                          <div className="max-w-56 truncate text-[11px] text-slate-500" title={r.p.name}>{r.p.name}{(r.p.pack_size ?? 1) > 1 ? ` · pack ${r.p.pack_size}` : ""}</div>
                        </td>
                        <td className="px-2 pt-2 text-right"><Num small value={r.sdv} base={Number(sd) || 0} onSet={(v) => setSd1(r.p.id, v)} /></td>
                        <td className="px-2 pt-3 text-right tabular-nums text-slate-700" title={`FG ${fmt(r.s.fg)} + WIP ${fmt(r.s.wip)} + warehouse ${fmt(r.s.wh)} + in transit ${fmt(r.s.tr)}${r.carry ? ` ${r.carry > 0 ? "+" : "−"} ${fmt(Math.abs(r.carry))} still to come in ${label(stockMonth!)}` : ""}`}>
                          {r.stockQty + r.carry ? fmt(r.stockQty + r.carry) : <span className="text-slate-300">0</span>}
                        </td>
                        {r.out.map((o, k) => (
                          <td key={k} className={`px-2 py-1.5 text-right ${k % 2 ? "" : "bg-slate-50/70"}`} title={`Safety stock ${fmt(o.ss)} · opening ${fmt(o.opening)} · need ${fmt(o.need)}`}>
                            <Num value={r.sched[k]} base={r.base[k]} onSet={(v) => setQty(r.p.id, ms[k], v)} />
                            <div className={`mt-0.5 text-base font-bold tabular-nums ${o.prod ? "text-emerald-800" : "text-slate-300"}`}>{fmt(o.prod)}</div>
                            <div className="text-[10px] tabular-nums text-slate-400">{o.excess ? <span className="font-semibold text-rose-600">excess {fmt(o.excess)}</span> : `cl. ${fmt(o.closing)}`}</div>
                          </td>
                        ))}
                        <td className="px-2 pt-3 text-right tabular-nums text-slate-700">{r.out[0].prod && r.p.price != null ? money(val(r, 0)) : <span className="text-slate-300">—</span>}</td>
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
              {!shown.length && <tr><td colSpan={N + 4} className="py-8 text-center text-slate-400">No FG with a schedule or stock{q || cust || onlyProd ? " for this filter" : ""}.</td></tr>}
            </tbody>
            {shown.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-300 text-right font-bold tabular-nums">
                  <td className="sticky left-0 z-10 bg-white py-2 pr-3 text-left">Total · {shown.length} FGs</td>
                  <td />
                  <td className="px-2">{fmt(sum(shown, (r) => r.stockQty + r.carry))}</td>
                  {ms.slice(0, N).map((m, k) => (
                    <td key={m} className={`px-2 ${k % 2 ? "" : "bg-slate-50"}`}>
                      <div className="text-xs font-semibold text-slate-500">{fmt(sum(shown, (r) => r.sched[k]))}</div>
                      <div className="text-base text-emerald-800">{fmt(sum(shown, (r) => r.out[k].prod))}</div>
                    </td>
                  ))}
                  <td className="px-2">{money(sum(shown, (r) => val(r, 0)))}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}

function Setting({ label, value, onChange, strong }: { label: string; value: string; onChange: (v: string) => void; strong?: boolean }) {
  return (
    <label className="text-xs font-semibold text-slate-500">
      {label}
      <input inputMode="numeric" className={`input mt-1 block w-28 bg-amber-50 text-right font-semibold tabular-nums text-slate-900 ${strong ? "ring-2 ring-amber-300" : ""}`} value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))} />
    </label>
  );
}

function Note({ tone, children }: { tone: "amber" | "sky"; children: React.ReactNode }) {
  return <div className={`rounded-xl px-4 py-2.5 text-sm ring-1 ${tone === "amber" ? "bg-amber-50 text-amber-900 ring-amber-200" : "bg-sky-50 text-sky-900 ring-sky-200"}`}>{children}</div>;
}

/** A number the PPC head can change: yellow; changed by hand = amber ring, the customer's number on hover. Empty = back to it. */
function Num({ value, base, onSet, small }: { value: number; base: number; onSet: (v: number | undefined) => void; small?: boolean }) {
  const changed = value !== base;
  const commit = (s: string) => {
    const v = s.trim() === "" ? undefined : Number(s.replace(/,/g, ""));
    if (v === undefined || (Number.isFinite(v) && v >= 0)) onSet(v === base ? undefined : v);
  };
  return (
    <input
      key={value}
      inputMode="numeric"
      defaultValue={value ? String(value) : ""}
      placeholder="0"
      title={changed ? `Changed by hand · was ${fmt(base)} (clear to go back)` : "Type to change"}
      className={`rounded-md bg-amber-50 px-1.5 py-0.5 text-right text-xs tabular-nums outline-none focus:ring-2 focus:ring-brand-400 ${small ? "w-12" : "w-[4.5rem]"} ${changed ? "font-semibold text-amber-900 ring-2 ring-amber-400" : "text-slate-700"}`}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
    />
  );
}
