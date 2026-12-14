"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { saveRows } from "@/app/actions";
import { fmt, money } from "@/lib/format";
import { addMonths, planRow, workDays, type PlanOut } from "@/lib/prodplan";

export type Prod = { id: string; code: string; name: string; customer: string | null; pack_size: number | null; price: number | null };
export type Stock = { product_id: string; kind: "mfg" | "mwip" | "mwh" | "mtr"; qty: number; as_on: string };
type Change = { sd?: number; sched?: number; fc?: number };
export type PlanRec = { month: string; working_days: number; next_working_days: number; safety_days: number; rest_days: number | null; changes: Record<string, Change>; result: Record<string, number>; updated_at: string };
type Props = { products: Prod[]; demand: Record<string, Record<string, number>>; stock: Stock[]; plans: PlanRec[] };

const label = (m: string) => new Date(m + "T00:00:00Z").toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }).replace(" ", "-");
const dmy = (d: string) => d.split("-").reverse().join(".");
const thisMonth = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7) + "-01";

export function ProdPlanView(props: Props) {
  // the monthly stock decides the month: a stock of the ~1st plans that month, of the ~20th the next one
  const asOn = props.stock.map((s) => s.as_on).sort().at(-1) ?? null;
  const stockMonth = asOn ? asOn.slice(0, 8) + "01" : null;
  const def = asOn ? (Number(asOn.slice(8)) < 15 ? stockMonth! : addMonths(stockMonth!, 1)) : thisMonth();
  const [month, setMonth] = useState(def);
  const base = stockMonth ?? thisMonth();
  const months = [...new Set([addMonths(base, -1), base, addMonths(base, 1), addMonths(base, 2), def, ...props.plans.map((p) => p.month)])].sort();
  return <Planner key={month} {...props} month={month} months={months} onMonth={setMonth} asOn={asOn} stockMonth={stockMonth} />;
}

function Planner({ products, demand, stock, plans, month, months, onMonth, asOn, stockMonth }: Props & { month: string; months: string[]; onMonth: (m: string) => void; asOn: string | null; stockMonth: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const next = addMonths(month, 1);
  const saved = plans.find((p) => p.month === month);
  const mode = !stockMonth ? "none" : month === stockMonth ? "start" : month === addMonths(stockMonth, 1) ? "next" : "other";
  const [wd, setWd] = useState(String(saved?.working_days ?? workDays(month)));
  const [wdNext, setWdNext] = useState(String(saved?.next_working_days ?? workDays(next)));
  const [sd, setSd] = useState(String(saved?.safety_days ?? 10));
  const [rest, setRest] = useState(String(saved?.rest_days ?? (mode === "next" ? workDays(stockMonth!, Number(asOn!.slice(8)) + 1) : 0)));
  const [changes, setChanges] = useState<Record<string, Change>>(saved?.changes ?? {});
  const [cust, setCust] = useState("");
  const [q, setQ] = useState("");
  const [onlyProd, setOnlyProd] = useState(false);
  const [msg, setMsg] = useState("");

  // stock per FG: FG + WIP + warehouse + in transit
  const st = new Map<string, { fg: number; wip: number; wh: number; tr: number }>();
  for (const s of stock) {
    const x = st.get(s.product_id) ?? { fg: 0, wip: 0, wh: 0, tr: 0 };
    x[({ mfg: "fg", mwip: "wip", mwh: "wh", mtr: "tr" } as const)[s.kind]] += Number(s.qty);
    st.set(s.product_id, x);
  }
  // planning the next month from a ~20th stock: what is still made and dispatched in the stock's month (pro rata by working days left)
  const prev = stockMonth ? plans.find((p) => p.month === stockMonth) : undefined;
  const wdS = prev?.working_days ?? (stockMonth ? workDays(stockMonth) : 0);
  const restN = Number(rest) || 0;
  const carryOf = (id: string) => {
    if (mode !== "next" || !wdS) return 0;
    const dispLeft = ((prev?.changes[id]?.sched ?? demand[id]?.[stockMonth!] ?? 0) * restN) / wdS;
    const prodLeft = prev?.result[id] != null ? (prev.result[id] * restN) / wdS : dispLeft; // no saved plan: production keeps pace with dispatch
    return Math.round(prodLeft - dispLeft);
  };

  const rows = products
    .map((p) => {
      const c = changes[p.id] ?? {};
      const baseSched = demand[p.id]?.[month] ?? 0;
      const baseFc = demand[p.id]?.[next] ?? 0;
      const s = st.get(p.id) ?? { fg: 0, wip: 0, wh: 0, tr: 0 };
      const stockQty = s.fg + s.wip + s.wh + s.tr;
      const sched = c.sched ?? baseSched;
      const fc = c.fc ?? baseFc;
      const sdv = c.sd ?? (Number(sd) || 0);
      const carry = carryOf(p.id);
      const out: PlanOut = planRow({ sched, fc, wd: Number(wd) || 0, wdNext: Number(wdNext) || 0, sd: sdv, stock: stockQty, pack: p.pack_size || 1, carry });
      return { p, c, baseSched, baseFc, sched, fc, sdv, s, stockQty, carry, out };
    })
    .filter((r) => r.sched || r.fc || r.stockQty);
  const customers = [...new Set(rows.map((r) => r.p.customer ?? "—"))].sort();
  const shown = rows
    .filter((r) => (!cust || (r.p.customer ?? "—") === cust) && (!q || `${r.p.code} ${r.p.name}`.toLowerCase().includes(q.toLowerCase())) && (!onlyProd || r.out.prod > 0))
    .sort((a, b) => (a.p.customer ?? "—").localeCompare(b.p.customer ?? "—") || b.out.prod - a.out.prod || a.p.code.localeCompare(b.p.code));
  const sum = (list: typeof rows, f: (r: (typeof rows)[number]) => number) => list.reduce((a, r) => a + f(r), 0);
  const value = (r: (typeof rows)[number]) => r.out.prod * (r.p.price ?? 0);
  const noPrice = shown.filter((r) => r.out.prod > 0 && r.p.price == null).length;

  const setChange = (id: string, k: keyof Change, v: number | undefined) =>
    setChanges((all) => {
      const c = { ...all[id], [k]: v };
      if (v === undefined) delete c[k];
      const n = { ...all, [id]: c };
      if (!Object.keys(c).length) delete n[id];
      return n;
    });

  const record = { month, working_days: Number(wd) || 0, next_working_days: Number(wdNext) || 0, safety_days: Number(sd) || 0, rest_days: mode === "next" ? restN : null, changes };
  const dirty = !saved || JSON.stringify({ ...record }) !== JSON.stringify({ month, working_days: saved.working_days, next_working_days: saved.next_working_days, safety_days: Number(saved.safety_days), rest_days: saved.rest_days, changes: saved.changes });
  const save = () =>
    start(async () => {
      const r = await saveRows("prod_plans", [{ ...record, result: Object.fromEntries(rows.map((x) => [x.p.id, x.out.prod])), updated_at: new Date().toISOString() }]);
      setMsg(r.ok ? `Production plan of ${label(month)} saved.` : "Error: " + r.error);
      if (r.ok) router.refresh();
    });

  const download = async () => {
    const { default: ExcelJS } = await import("exceljs");
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(`Plan ${label(month)}`);
    ws.addRow([`Production plan ${label(month)}`, "", `Working days ${wd} / ${label(next)} ${wdNext}`, "", `Safety days ${sd}`, "", asOn ? `Stock as on ${dmy(asOn)}` : "No monthly stock"]).font = { bold: true };
    ws.addRow([]);
    const head = ["Customer", "FG code", "Name", `Schedule ${label(month)}`, `Forecast ${label(next)}`, "Safety days", "Safety stock", "FG", "WIP", "Warehouse", "In transit", "Total stock", ...(mode === "next" ? ["Left this month (+/-)"] : []), "Pack", "Production", "Per day", "Excess", "Price ₹", "Value ₹"];
    const h = ws.addRow(head);
    h.font = { bold: true, color: { argb: "FFFFFFFF" } };
    h.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF14532D" } }));
    for (const r of shown)
      ws.addRow([r.p.customer ?? "", r.p.code, r.p.name, r.sched, r.fc, r.sdv, r.out.ss, r.s.fg, r.s.wip, r.s.wh, r.s.tr, r.stockQty, ...(mode === "next" ? [r.carry] : []), r.p.pack_size || 1, r.out.prod, r.out.perDay, r.out.excess, r.p.price ?? "", r.p.price != null ? value(r) : ""]);
    const t = ws.addRow(["Total", "", "", sum(shown, (r) => r.sched), sum(shown, (r) => r.fc), "", sum(shown, (r) => r.out.ss), sum(shown, (r) => r.s.fg), sum(shown, (r) => r.s.wip), sum(shown, (r) => r.s.wh), sum(shown, (r) => r.s.tr), sum(shown, (r) => r.stockQty), ...(mode === "next" ? [sum(shown, (r) => r.carry)] : []), "", sum(shown, (r) => r.out.prod), "", sum(shown, (r) => r.out.excess), "", sum(shown, value)]);
    t.font = { bold: true };
    ws.columns.forEach((c, i) => (c.width = i === 2 ? 36 : i < 2 ? 18 : 13));
    ws.views = [{ state: "frozen", ySplit: 3, xSplit: 2 }];
    const url = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()]));
    Object.assign(document.createElement("a"), { href: url, download: `Production plan ${label(month)}.xlsx` }).click();
    URL.revokeObjectURL(url);
  };

  const groups = customers.filter((c) => shown.some((r) => (r.p.customer ?? "—") === c));
  const cols = mode === "next" ? 11 : 10;

  return (
    <div className="space-y-4">
      {/* settings */}
      <div className="card flex flex-wrap items-end gap-x-5 gap-y-3 p-4">
        <label className="text-xs font-semibold text-slate-500">
          Plan month
          <select className="input mt-1 block w-32 font-semibold text-slate-900" value={month} onChange={(e) => onMonth(e.target.value)}>
            {months.map((m) => <option key={m} value={m}>{label(m)}{plans.some((p) => p.month === m) ? " ✓" : ""}</option>)}
          </select>
        </label>
        <Setting label={`Working days ${label(month)}`} value={wd} onChange={setWd} />
        <Setting label={`Working days ${label(next)}`} value={wdNext} onChange={setWdNext} />
        <Setting label="Safety days (all FGs)" value={sd} onChange={setSd} strong />
        {mode === "next" && <Setting label={`Working days left in ${label(stockMonth!)}`} value={rest} onChange={setRest} />}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500">{saved ? `Saved ${new Date(saved.updated_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}` : "Not saved yet"}{saved && dirty ? " · changed" : ""}</span>
          <button type="button" className="btn" onClick={download}>⬇ Excel</button>
          <button type="button" className="btn-primary" disabled={pending || !dirty} onClick={save}>{pending ? "Saving…" : "Save plan"}</button>
        </div>
      </div>

      {/* where the stock comes from */}
      {mode === "none" && <Note tone="amber">⚠ No Monthly FG stock uploaded: stock is counted as 0. <Link className="underline" href="/fg-stock/monthly">Upload it</Link>.</Note>}
      {mode === "start" && <Note tone="sky">Stock as on <b>{dmy(asOn!)}</b> (Monthly FG stock) is the stock at the start of {label(month)}.</Note>}
      {mode === "next" && (
        <Note tone="sky">
          Stock as on <b>{dmy(asOn!)}</b>: {label(month)} is planned from it. Stock at the start of {label(month)} = stock + production still to make − schedule still to dispatch in {label(stockMonth!)} ({restN} of {wdS} working days left
          {prev ? `, production from the saved ${label(stockMonth!)} plan` : `; no saved ${label(stockMonth!)} plan, so production is taken to keep pace with dispatch`}).
        </Note>
      )}
      {mode === "other" && <Note tone="amber">⚠ The stock is as on <b>{dmy(asOn!)}</b>, not for {label(month)}: it is used as the stock at the start of {label(month)} anyway. Check it.</Note>}

      {/* totals */}
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Tile title={`Schedule ${label(month)}`} big={fmt(sum(rows, (r) => r.sched))} sub={`${rows.filter((r) => r.sched).length} FGs`} />
        <Tile title="Safety stock" big={fmt(sum(rows, (r) => r.out.ss))} sub={`${sd} days of ${label(next)} forecast`} />
        <Tile title={mode === "next" ? `Stock at start of ${label(month)}` : "Stock"} big={fmt(sum(rows, (r) => r.out.opening))} sub="FG + WIP + warehouse + in transit" />
        <Tile dark title="Production plan" big={fmt(sum(rows, (r) => r.out.prod))} sub={`${money(sum(rows, value))} · ${fmt(Math.ceil(sum(rows, (r) => r.out.prod) / (Number(wd) || 1)))} / day`} />
        <Tile red={rows.some((r) => r.out.excess)} title="Excess stock" big={fmt(sum(rows, (r) => r.out.excess))} sub={`${rows.filter((r) => r.out.excess).length} FGs: no production needed`} />
      </div>

      {/* table */}
      <div className="card p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <select className="input w-48" value={cust} onChange={(e) => setCust(e.target.value)}>
            <option value="">All customers ({rows.length} FGs)</option>
            {customers.map((c) => <option key={c} value={c}>{c} ({rows.filter((r) => (r.p.customer ?? "—") === c).length})</option>)}
          </select>
          <input className="input w-56" placeholder="Search FG code / name" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="flex items-center gap-1.5 text-sm text-slate-600"><input type="checkbox" checked={onlyProd} onChange={(e) => setOnlyProd(e.target.checked)} /> Only FGs to produce</label>
          {Object.keys(changes).length > 0 && <span className="chip bg-amber-100 text-amber-800">✎ {Object.keys(changes).length} FG{Object.keys(changes).length > 1 ? "s" : ""} changed by hand</span>}
          {noPrice > 0 && <span className="chip bg-slate-100 text-slate-600">{noPrice} FGs to produce have no price (value not counted)</span>}
          {msg && <span className="text-sm font-medium text-emerald-700">{msg}</span>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-right text-[11px] uppercase tracking-wide text-slate-500">
                <th className="py-2 pr-3 text-left">FG</th>
                <th className="px-2">Schedule<div className="normal-case">{label(month)}</div></th>
                <th className="px-2">Forecast<div className="normal-case">{label(next)}</div></th>
                <th className="px-2">Safety<div className="normal-case">days</div></th>
                <th className="px-2">Safety<div className="normal-case">stock</div></th>
                <th className="px-2">Stock</th>
                {mode === "next" && <th className="px-2" title={`Production − dispatch still to come in ${label(stockMonth!)}`}>Left in<div className="normal-case">{label(stockMonth!)} ±</div></th>}
                <th className="bg-emerald-50 px-3 text-emerald-900">Production</th>
                <th className="px-2">Per day</th>
                <th className="px-2">Excess</th>
                <th className="px-2">Value ₹</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => {
                const list = shown.filter((r) => (r.p.customer ?? "—") === g);
                return [
                  <tr key={"h" + g} className="bg-slate-50">
                    <td className="py-1.5 pr-3 text-xs font-bold uppercase tracking-wide text-slate-700">{g} <span className="font-normal normal-case text-slate-400">· {list.length} FGs</span></td>
                    <td className="px-2 text-right text-xs font-semibold tabular-nums text-slate-600">{fmt(sum(list, (r) => r.sched))}</td>
                    <td colSpan={mode === "next" ? 5 : 4} />
                    <td className="bg-emerald-50 px-3 text-right text-xs font-bold tabular-nums text-emerald-900">{fmt(sum(list, (r) => r.out.prod))}</td>
                    <td colSpan={2} />
                    <td className="px-2 text-right text-xs font-semibold tabular-nums text-slate-600">{money(sum(list, value))}</td>
                  </tr>,
                  ...list.map((r) => (
                    <tr key={r.p.id} className="border-t border-slate-100 hover:bg-slate-50/60">
                      <td className="py-1.5 pr-3">
                        <div className="font-mono text-xs font-semibold text-slate-900">{r.p.code}</div>
                        <div className="max-w-64 truncate text-[11px] text-slate-500" title={r.p.name}>{r.p.name}{(r.p.pack_size ?? 1) > 1 ? ` · pack ${r.p.pack_size}` : ""}</div>
                      </td>
                      <td className="px-2 text-right"><Num value={r.sched} base={r.baseSched} onSet={(v) => setChange(r.p.id, "sched", v)} /></td>
                      <td className="px-2 text-right"><Num value={r.fc} base={r.baseFc} onSet={(v) => setChange(r.p.id, "fc", v)} /></td>
                      <td className="px-2 text-right"><Num small value={r.sdv} base={Number(sd) || 0} onSet={(v) => setChange(r.p.id, "sd", v)} /></td>
                      <td className="px-2 text-right tabular-nums text-slate-600">{fmt(r.out.ss)}</td>
                      <td className="px-2 text-right tabular-nums text-slate-700" title={`FG ${fmt(r.s.fg)} + WIP ${fmt(r.s.wip)} + warehouse ${fmt(r.s.wh)} + in transit ${fmt(r.s.tr)}`}>
                        {r.stockQty ? fmt(r.stockQty) : <span className="text-slate-300">0</span>}
                      </td>
                      {mode === "next" && <td className={`px-2 text-right tabular-nums ${r.carry < 0 ? "text-rose-600" : "text-slate-600"}`}>{r.carry ? (r.carry > 0 ? "+" : "") + fmt(r.carry) : "—"}</td>}
                      <td className="bg-emerald-50 px-3 text-right text-base font-bold tabular-nums text-emerald-900">{r.out.prod ? fmt(r.out.prod) : <span className="text-sm font-normal text-slate-300">0</span>}</td>
                      <td className="px-2 text-right tabular-nums text-slate-600">{r.out.perDay ? fmt(r.out.perDay) : "—"}</td>
                      <td className="px-2 text-right tabular-nums">{r.out.excess ? <span className="font-semibold text-rose-600">{fmt(r.out.excess)}</span> : <span className="text-slate-300">—</span>}</td>
                      <td className="px-2 text-right tabular-nums text-slate-700">{r.out.prod && r.p.price != null ? money(value(r)) : <span className="text-slate-300">—</span>}</td>
                    </tr>
                  )),
                ];
              })}
              {!shown.length && <tr><td colSpan={cols + 1} className="py-8 text-center text-slate-400">No FG with a schedule, forecast or stock{q || cust || onlyProd ? " for this filter" : ""}.</td></tr>}
            </tbody>
            {shown.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-300 text-right font-bold tabular-nums">
                  <td className="py-2 pr-3 text-left">Total · {shown.length} FGs</td>
                  <td className="px-2">{fmt(sum(shown, (r) => r.sched))}</td>
                  <td className="px-2">{fmt(sum(shown, (r) => r.fc))}</td>
                  <td />
                  <td className="px-2">{fmt(sum(shown, (r) => r.out.ss))}</td>
                  <td className="px-2">{fmt(sum(shown, (r) => r.stockQty))}</td>
                  {mode === "next" && <td className="px-2">{fmt(sum(shown, (r) => r.carry))}</td>}
                  <td className="bg-emerald-100 px-3 text-base text-emerald-900">{fmt(sum(shown, (r) => r.out.prod))}</td>
                  <td className="px-2">{fmt(sum(shown, (r) => r.out.perDay))}</td>
                  <td className="px-2 text-rose-600">{fmt(sum(shown, (r) => r.out.excess))}</td>
                  <td className="px-2">{money(sum(shown, value))}</td>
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

function Tile({ title, big, sub, dark, red }: { title: string; big: string; sub: string; dark?: boolean; red?: boolean }) {
  return (
    <div className={`card p-4 ${dark ? "bg-brand-800 text-white" : ""}`}>
      <div className={`text-xs font-semibold uppercase tracking-wide ${dark ? "text-white/70" : "text-slate-500"}`}>{title}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${dark ? "" : red ? "text-rose-600" : "text-slate-900"}`}>{big}</div>
      <div className={`text-xs ${dark ? "text-white/70" : "text-slate-500"}`}>{sub}</div>
    </div>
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
      className={`rounded-md bg-amber-50 px-1.5 py-1 text-right tabular-nums outline-none focus:ring-2 focus:ring-brand-400 ${small ? "w-14" : "w-20"} ${changed ? "font-semibold text-amber-900 ring-2 ring-amber-400" : "text-slate-800"}`}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
    />
  );
}
