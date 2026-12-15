"use client";
import { Fragment, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { deleteRows, saveRows } from "@/app/actions";
import { fmt1, type Plan } from "@/lib/engine";
import { fmt } from "@/lib/format";
import { actualOee, actualVsCycle, aligned, guessOee, lineLoad, lineNeed, menTotal as wholeMen, pcsPerShift, shiftPlan, type Basis, type CapLine, type LineModel, type LoadMonth, type Made } from "@/lib/capacity";

type P = { id: string; code: string; name: string; customer: string | null };
type Props = {
  months: string[]; wd: number[]; planSaved: boolean; hasStock: boolean; products: P[]; prod: Record<string, number[]>;
  lines: CapLine[]; models: LineModel[]; manpower: Plan | null; made: Made[];
};
type Save = (what: string, f: () => Promise<{ ok: boolean; error?: string }>) => void;

const label = (m: string) => new Date(m + "T00:00:00Z").toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }).replace(" ", "-");
const pct = (u: number) => Math.round(u * 100) + "%";
/** colour and word together: the word says it without the colour */
const STATUS = {
  none: { word: "No plan", bar: "bg-slate-200", text: "text-slate-400", chip: "bg-slate-100 text-slate-500" },
  ok: { word: "OK", bar: "bg-emerald-500", text: "text-emerald-700", chip: "bg-emerald-100 text-emerald-800" },
  tight: { word: "Nearly full", bar: "bg-amber-500", text: "text-amber-700", chip: "bg-amber-100 text-amber-800" },
  over: { word: "Overload", bar: "bg-rose-500", text: "text-rose-700", chip: "bg-rose-100 text-rose-800" },
};
const status = (m: LoadMonth) => STATUS[m.perDay <= 0 ? "none" : m.util > 1 ? "over" : m.util > 0.9 ? "tight" : "ok"];

const TABS = [["load", "Utilization"], ["plan", "6-month shift plan"], ["oee", "Takt & OEE"], ["men", "Manpower"], ["setup", "Lines & models"]] as const;

export function CapacityView({ months, wd, planSaved, hasStock, products, prod, lines, models, manpower, made }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("load");
  const [basis, setBasis] = useState<Basis>("cycle");
  const [k, setK] = useState(0); // month of the tiles
  const [open, setOpen] = useState<string | null>(null);

  const save: Save = (what, f) =>
    start(async () => {
      const r = await f();
      setMsg(r.ok ? `Saved: ${what}` : "Error: " + r.error);
      if (r.ok) router.refresh();
    });

  const byId = new Map(products.map((p) => [p.id, p]));
  const live = models.filter((m) => byId.has(m.product_id)); // active FGs only
  const loads = lines.map((l) => lineLoad(l, live, prod, wd, basis));
  const planned = products.filter((p) => prod[p.id]?.some((q) => q > 0));
  const loose = planned.filter((p) => aligned(p.id, live) < 100);
  const few = planned.length < 10; // ponytail: a fixed limit; most FGs have no customer schedule yet
  const noCap = loads.filter((l) => l.noCapacity);

  const absent = manpower?.absenteeism_men ?? 0;
  const available = manpower?.available_manpower ?? 0;
  const menTotal = months.map((_, i) => loads.reduce((a, l) => a + l.months[i].men, 0) + absent);
  const gap = (i: number) => Math.ceil(menTotal[i] - available - 1e-9);

  const busiest = loads.filter((l) => l.months[k].qty > 0).sort((a, b) => b.months[k].util - a.months[k].util)[0];
  const over = loads.filter((l) => l.months[k].util > 1);
  const total = planned.reduce((a, p) => a + prod[p.id][k], 0);

  return (
    <div className="space-y-4">
      {/* month + basis */}
      <div className="card flex flex-wrap items-center gap-x-6 gap-y-3 p-4">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Month">
          {months.map((m, i) => (
            <button key={m} type="button" aria-pressed={i === k} onClick={() => setK(i)} className={`rounded-xl px-3 py-1.5 text-sm font-semibold transition ${i === k ? "bg-brand-800 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
              {label(m)} <span className={`text-[11px] font-normal ${i === k ? "text-white/70" : "text-slate-400"}`}>{wd[i]} days</span>
            </button>
          ))}
        </div>
        <label className="ml-auto flex items-center gap-2 text-xs font-semibold text-slate-500">
          Capacity from
          <select className="input py-1.5" value={basis} onChange={(e) => setBasis(e.target.value as Basis)}>
            <option value="cycle">Cycle time (formula)</option>
            <option value="actual">Actual pcs / shift</option>
          </select>
        </label>
        <Formula lines={lines} basis={basis} save={save} />
      </div>

      {/* what needs attention */}
      {loose.length > 0 && (
        <Warn>
          <b>{loose.length} FG{loose.length > 1 ? "s" : ""} with production {loose.length > 1 ? "are" : "is"} not fully on a line</b>, so that load is missing here: {loose.map((p) => `${p.code} (${aligned(p.id, live)}% on a line)`).join(", ")}.{" "}
          <button type="button" className="font-semibold underline" onClick={() => setTab("setup")}>Put on a line</button>
        </Warn>
      )}
      {noCap.length > 0 && <Warn><b>No capacity set for {noCap.map((l) => l.line.name).join(", ")}</b>: type pcs / shift or a cycle time in Lines & models.</Warn>}
      {few && (
        <Warn>
          Only <b>{planned.length} of {products.length} FGs</b> have a production plan now, so most lines look empty and <b>men needed is far too low</b>. A line fills up when its customer&apos;s schedule is <Link className="underline" href="/requirements/upload">uploaded</Link> and its parts are linked to our FG.
        </Warn>
      )}
      {!hasStock && <Warn>No <Link className="underline" href="/fg-stock/monthly">Monthly FG stock</Link> uploaded: production, shifts and men are higher than needed if you have stock.</Warn>}

      {/* the month in four numbers */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile title={`Production ${label(months[k])}`} big={fmt(total)} sub={`${planned.filter((p) => prod[p.id][k] > 0).length} FGs · ${planSaved ? "saved production plan" : "production plan not saved yet"}`} />
        <Tile title="Busiest line" big={busiest ? `${busiest.line.name} ${pct(busiest.months[k].util)}` : "—"} sub={busiest ? `${fmt1(busiest.months[k].perDay)} of ${busiest.line.max_shifts} shifts / day` : "No line has a plan this month"} />
        <Tile title="Overloaded lines" big={String(over.length)} tone={over.length ? "text-rose-600" : undefined} sub={over.length ? over.map((l) => `${l.line.name}: ${fmt(l.months[k].short)} pcs short`).join(" · ") : "Every line can make its plan"} />
        <Tile title="Men needed" big={fmt1(menTotal[k])} tone={gap(k) > 0 ? "text-rose-600" : undefined} sub={manpower ? (gap(k) > 0 ? `${available} available: ${gap(k)} more needed` : few ? `${available} available · only ${planned.length} FGs planned so far` : `${available} available: enough`) : "Available men not set"} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-xl bg-slate-200/60 p-1" role="tablist">
          {TABS.map(([id, name]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition ${tab === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}>{name}</button>
          ))}
        </div>
        {(msg || pending) && <span role="status" className={`text-sm font-medium ${msg.startsWith("Error") && !pending ? "text-rose-700" : "text-emerald-700"}`}>{pending ? "Saving…" : msg}</span>}
      </div>

      {tab === "load" && (
        <div className="card p-4">
          <p className="mb-3 text-xs text-slate-500">
            % = shifts needed ÷ shifts the line can run. Click a line to see its models.{" "}
            <span className="ml-1 whitespace-nowrap">{[STATUS.ok, STATUS.tight, STATUS.over].map((s, i) => <span key={s.word} className={`chip ml-1 ${s.chip}`}>{s.word} {["up to 90%", "90–100%", "over 100%"][i]}</span>)}</span>
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                  <th className="sticky left-0 z-10 bg-white py-2 pr-3 text-left">Assembly line</th>
                  {months.map((m, i) => <th key={m} className={`min-w-28 px-3 text-left ${i === k ? "text-slate-900" : ""}`}>{label(m)}</th>)}
                </tr>
              </thead>
              <tbody>
                {loads.map((l) => {
                  const on = open === l.line.id;
                  const used = l.models.filter((m) => m.qty.some((q) => q > 0));
                  return (
                    <Fragment key={l.line.id}>
                      <tr className={`border-t border-slate-100 ${on ? "bg-slate-50" : ""}`}>
                        <td className={`sticky left-0 z-10 py-2.5 pr-3 ${on ? "bg-slate-50" : "bg-white"}`}>
                          <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : l.line.id)} className="group text-left">
                            <span className="font-semibold text-slate-900 group-hover:underline">{on ? "▾" : "▸"} {l.line.name}</span>
                            <span className="block pl-4 text-[11px] text-slate-500">{l.line.fixed_shifts && !l.models.length ? `always ${l.line.fixed_shifts} shift` : `${fmt(pcsPerShift(l.line, null, basis))} pcs / shift`} · max {l.line.max_shifts} / day</span>
                          </button>
                        </td>
                        {l.months.map((m, i) => {
                          const s = status(m);
                          return (
                            <td key={i} className="px-3 py-2.5 align-top" title={`${fmt(m.qty)} pcs · ${fmt1(m.shifts)} shifts in the month · ${s.word}`}>
                              {m.perDay > 0 ? (
                                <>
                                  <div className="flex items-baseline justify-between gap-2">
                                    <span className={`text-base font-bold tabular-nums ${s.text}`}>{pct(m.util)}</span>
                                    {m.util > 0.9 && <span className={`text-[10px] font-semibold ${s.text}`}>{s.word}</span>}
                                  </div>
                                  <div className="my-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${s.bar}`} style={{ width: `${Math.min(100, m.util * 100)}%` }} /></div>
                                  <div className="text-[11px] tabular-nums text-slate-500">{m.perDay < 0.1 ? "<0.1" : fmt1(m.perDay)} shifts / day</div>
                                  {m.short > 0 && <div className="text-[11px] font-semibold tabular-nums text-rose-700">{fmt(m.short)} pcs short</div>}
                                </>
                              ) : <span className="text-xs text-slate-300">No plan</span>}
                            </td>
                          );
                        })}
                      </tr>
                      {on && (
                        <>
                          {used.map((m) => (
                            <tr key={m.product_id} className="bg-slate-50/60 text-xs">
                              <td className="sticky left-0 z-10 bg-slate-50 py-1.5 pl-4 pr-3">
                                <span className="font-mono font-semibold text-slate-800">{byId.get(m.product_id)!.code}</span>
                                <span className="block max-w-56 truncate text-[11px] text-slate-500">{byId.get(m.product_id)!.name} · {fmt(m.pcs)} / shift{m.share_pct < 100 ? ` · ${m.share_pct}% here` : ""}</span>
                              </td>
                              {m.qty.map((q, i) => <td key={i} className="px-3 tabular-nums text-slate-700">{q ? `${fmt(Math.round(q))} pcs` : <span className="text-slate-300">—</span>}{q > 0 && m.pcs > 0 && <span className="block text-[11px] text-slate-400">{fmt1(q / m.pcs)} shifts</span>}</td>)}
                            </tr>
                          ))}
                          <tr className="bg-slate-50/60 text-xs"><td colSpan={months.length + 1} className="pb-3 pl-4 pt-1 text-slate-500">{used.length ? `${l.models.length - used.length} more models on this line have no production plan.` : l.models.length ? `${l.models.length} models on this line, none with a production plan.` : "No model on this line."}</td></tr>
                        </>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <details className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
            <summary className="cursor-pointer font-semibold text-slate-800">How it is calculated</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-5">
              <li>Pcs / shift = work hours × 60 × 60 × efficiency % ÷ cycle time (7 h at 90% and 40 sec = 567). Efficiency leaves time for washroom, tea and small stops. “Actual” uses the pcs / shift typed for the line instead.</li>
              <li>Shifts in the month = production qty ÷ pcs / shift, added up for all models of the line.</li>
              <li>Shifts / day = shifts in the month ÷ working days (Sundays and holidays off).</li>
              <li>Utilization % = shifts / day ÷ shifts the line can run per day.</li>
              <li>Men = men / shift × shifts / day (rounded up to 0.1), all lines, + absenteeism cover.</li>
            </ol>
          </details>
        </div>
      )}

      {tab === "plan" && <SixMonths loads={loads} months={months} wd={wd} basis={basis} manpower={manpower} few={few ? `${planned.length} of ${products.length}` : ""} save={save} toSetup={() => setTab("setup")} />}

      {tab === "oee" && <TaktOee loads={loads} models={live} made={made} k={k} month={label(months[k])} days={wd[k]} />}

      {tab === "men" && (
        <div className="card p-4">
          <div className="mb-3 flex flex-wrap items-end gap-4">
            {manpower ? (
              <>
                <Field label="Men available now" value={available} max={9999} zero onSet={(v) => save("Men available", () => saveRows("plans", [{ ...manpower, available_manpower: v }]))} />
                <Field label="Absenteeism cover (men)" value={absent} max={9999} zero onSet={(v) => save("Absenteeism cover", () => saveRows("plans", [{ ...manpower, absenteeism_men: v }]))} />
                <span className="pb-2 text-xs text-slate-500">Same numbers as in the S&OP plan “{manpower.name}”.</span>
              </>
            ) : <span className="text-sm text-slate-500">Men available and absenteeism come from Plans (S&OP): create or import a plan there.</span>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                  <th className="sticky left-0 bg-white py-2 pr-3 text-left">Assembly line</th><th className="px-3">Men / shift</th>
                  {months.map((m) => <th key={m} className="min-w-24 px-3">{label(m)}</th>)}
                </tr>
              </thead>
              <tbody>
                {loads.map((l) => (
                  <tr key={l.line.id} className="border-t border-slate-100">
                    <td className="sticky left-0 bg-white py-2 pr-3 text-left font-semibold text-slate-900">{l.line.name}</td>
                    <td className="px-3 text-slate-500">{l.line.man_per_shift}</td>
                    {l.months.map((m, i) => <td key={i} className="px-3">{m.men ? <>{fmt1(m.men)}<span className="block text-[11px] text-slate-400">{fmt1(m.planned)} shifts</span></> : <span className="text-slate-300">—</span>}</td>)}
                  </tr>
                ))}
                <tr className="border-t border-slate-100"><td className="sticky left-0 bg-white py-2 pr-3 text-left">Absenteeism cover</td><td />{months.map((m) => <td key={m} className="px-3">{absent}</td>)}</tr>
              </tbody>
              <tfoot className="font-bold">
                <tr className="border-t-2 border-slate-300"><td className="sticky left-0 bg-white py-2 pr-3 text-left">Men needed</td><td />{menTotal.map((x, i) => <td key={i} className="px-3 text-base">{fmt1(x)}</td>)}</tr>
                {manpower && <tr><td className="sticky left-0 bg-white py-1 pr-3 text-left">Against {available} available</td><td />{months.map((m, i) => <td key={m} className={`px-3 ${gap(i) > 0 ? "text-rose-700" : "text-emerald-700"}`}>{gap(i) > 0 ? `${gap(i)} more` : gap(i) < 0 ? `${-gap(i)} free` : "exact"}</td>)}</tr>}
              </tfoot>
            </table>
          </div>
          {basis === "cycle" && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Men / shift are those of your actual output. If a line needs more men to reach the cycle-time output, change men / shift in Lines & models, else men needed is too low.</p>}
          <p className="mt-3 text-xs text-slate-500">A part shift counts as part of a man (0.2 shift × 1 man = 0.2), as in your Excel: those people work on another line the rest of the day. On an overloaded line the men are for all the shifts needed, also those over the line&apos;s limit.</p>
        </div>
      )}

      {tab === "setup" && <Setup loads={loads} products={products} models={live} loose={loose} save={save} pending={pending} />}
    </div>
  );
}

/** One shift number per line for all 6 months, the people that needs, and whether every month is covered. */
function SixMonths({ loads, months, wd, basis, manpower, few, save, toSetup }: { loads: ReturnType<typeof lineLoad>[]; months: string[]; wd: number[]; basis: Basis; manpower: Plan | null; few: string; save: Save; toSetup: () => void }) {
  const rows = loads.map((l) => ({ l: l.line, noCap: l.noCapacity, p: shiftPlan(l, wd) }));
  const absent = manpower?.absenteeism_men ?? 0;
  const have = manpower?.available_manpower ?? 0;
  const need = wholeMen(rows.map((r) => r.p), absent);
  const more = Math.ceil(need - have);
  const tooMany = rows.filter((r) => r.p.needed > r.l.max_shifts);
  const busy = rows.filter((r) => r.p.months.some((m) => m.need > 0));
  const sh = (n: number) => `${fmt(Math.round(n * 100) / 100)} shift${n === 1 ? "" : "s"}`;
  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-center gap-x-8 gap-y-2 p-4">
        <div><div className="text-xs font-semibold text-slate-500">Men needed for 6 months</div><div className="text-3xl font-bold tabular-nums text-slate-900">{need}</div></div>
        {manpower ? (
          <>
            <div><div className="text-xs font-semibold text-slate-500">Available now</div><div className="text-3xl font-bold tabular-nums text-slate-900">{have}</div></div>
            <div><div className="text-xs font-semibold text-slate-500">Take on contract</div><div className={`text-3xl font-bold tabular-nums ${more > 0 ? "text-rose-700" : few ? "text-slate-400" : "text-emerald-700"}`}>{more <= 0 && few ? "Not known yet" : more > 0 ? `Take ${more} more` : more < 0 ? `${-more} free` : "Exact"}</div></div>
          </>
        ) : <p className="text-sm text-slate-500">Men available are not set: create or import a plan in Plans (S&OP).</p>}
        <p className="max-w-md text-xs text-slate-500">
          With {absent} men for absenteeism. Rounded up once, on the total.{" "}
          {basis === "cycle" ? <>Uses the cycle-time formula. For a contract, also look at <b>Actual pcs / shift</b> (chosen at the top): it is what the lines really make.</> : "Uses your actual pcs / shift."}
        </p>
      </div>
      {few && <Warn><b>Do not take people on contract with this number yet:</b> only {few} FGs have a production plan. Upload all customers&apos; schedules first.</Warn>}
      {tooMany.map(({ l, p }) => (
        <div key={l.id} role="alert" className="rounded-xl bg-rose-50 px-4 py-2.5 text-sm text-rose-900 ring-1 ring-rose-200">
          <b>{l.name} needs {sh(p.needed)} a day, but it can run only {fmt1(l.max_shifts)}.</b> Put some of its models on another line{l.plan_shifts == null && "; the men are counted for all the shifts needed"}.{" "}
          <button type="button" className="font-semibold underline" onClick={toSetup}>Lines & models</button>
        </div>
      ))}

      <div className="card overflow-x-auto p-4">
        <table className="w-full text-right text-sm tabular-nums">
          <thead>
            <tr className="border-b border-slate-200">
              {[["Line", ""], ["Shifts today", "aaj kitni chal rahi hai"], ["Shifts needed", "order ke liye kitni chahiye"], ["Shifts we will run", "6 mahine, aap badal sakte ho"], ["What to do", "kya karna hai"], ["Men in 1 shift", "1 shift mein aadmi"], ["Total men", "kul aadmi"], ["Order complete?", "order poora hoga?"]].map(([h, hint], i) => (
                <th key={h} className={`px-3 py-2 align-bottom text-xs font-semibold text-slate-800 ${i === 0 ? "sticky left-0 bg-white pl-0" : ""} ${[0, 4, 7].includes(i) ? "text-left" : ""}`}>{h}<span className="block text-[11px] font-normal text-slate-500">{hint}</span></th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ l, p, noCap }) => {
              const diff = l.now_shifts == null || (p.plan === 0 && l.plan_shifts == null) ? null /* no plan uploaded: no advice */ : Math.round((p.plan - l.now_shifts) * 100) / 100;
              const late = p.months.reduce((a, m, i) => (m.short > p.months[a].short ? i : a), 0);
              const noOrder = p.needed === 0 && !noCap;
              const set = (what: string, o: Partial<CapLine>) => save(`${l.name}: ${what}`, () => saveRows("lines", [{ ...l, ...o }]));
              return (
                <tr key={l.id} className="border-t border-slate-100">
                  <td className="sticky left-0 bg-white py-2 pr-3 text-left font-semibold text-slate-900">{l.name}</td>
                  <td className="px-3"><Num name={`${l.name}: shifts now`} value={l.now_shifts} max={3} zero nullable onSet={(v) => set("shifts now", { now_shifts: v })} /></td>
                  <td className="px-3">{noOrder ? "—" : fmt1(p.needed)}</td>
                  <td className="px-3"><Num name={`${l.name}: planned shifts`} value={noOrder && l.plan_shifts == null ? null : p.plan} max={l.max_shifts} zero nullable onSet={(v) => set(v === null ? "plan = needed" : "planned shifts", { plan_shifts: v })} />{l.plan_shifts != null && <button type="button" className="block w-full pt-0.5 text-right text-[11px] text-slate-500 underline" onClick={() => set("plan = needed", { plan_shifts: null })}>↩ Undo</button>}</td>
                  <td className={`whitespace-nowrap px-3 text-left font-semibold ${!diff ? "text-slate-400" : diff > 0 ? "text-rose-700" : "text-emerald-700"}`}>{diff === null ? "—" : diff === 0 ? "No change" : `${diff > 0 ? "▲ Add" : "▼ Cut"} ${fmt(Math.abs(diff))} shift${Math.abs(diff) === 1 ? "" : "s"}`}</td>
                  <td className="px-3 text-slate-500">{l.man_per_shift}</td>
                  <td className="px-3 font-semibold">{noOrder && !p.men ? "—" : fmt1(p.men)}</td>
                  <td className="px-3 text-left text-xs">
                    {noCap ? <span className="text-amber-800">Add pcs / shift in Lines & models</span>
                      : p.months.every((m) => m.need === 0) ? <span className="text-slate-400">{l.fixed_shifts ? "Always runs" : "Order not uploaded yet"}</span>
                      : p.months[late].short > 0 ? <span className="font-semibold text-rose-700">No: {fmt(p.months[late].short)} pcs less by end of {label(months[late])}</span>
                      : <span className="font-semibold text-emerald-700">Yes, all 6 months</span>}
                  </td>
                </tr>
              );
            })}
            <tr className="border-t border-slate-100"><td className="sticky left-0 bg-white py-2 pr-3 text-left">Extra men for absent days</td><td colSpan={5} /><td className="px-3 font-semibold">{absent}</td><td /></tr>
          </tbody>
          <tfoot><tr className="border-t-2 border-slate-300 font-bold"><td className="sticky left-0 bg-white py-2 pr-3 text-left">Total men to keep</td><td colSpan={5} /><td className="px-3 text-base">{need}</td><td /></tr></tfoot>
        </table>
      </div>

      {busy.length > 0 && (
        <div className="card overflow-x-auto p-4">
          <h2 className="font-semibold text-slate-900">Check of every month</h2>
          <table className="mt-2 w-full text-right text-sm tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500"><th className="sticky left-0 bg-white py-2 pr-3 text-left">Assembly line</th><th className="px-3 text-left">Pcs</th>{months.map((m) => <th key={m} className="min-w-24 px-3">{label(m)}</th>)}</tr>
            </thead>
            <tbody>
              {busy.map(({ l, p }) => (["need", "make", "stock"] as const).map((key, i) => (
                <tr key={l.id + key} className={i === 0 ? "border-t border-slate-200" : ""}>
                  <td className="sticky left-0 bg-white py-1 pr-3 text-left font-semibold text-slate-900">{i === 0 && l.name}</td>
                  <td className="px-3 text-left text-xs text-slate-500">{["Order", "We make", "Extra stock"][i]}</td>
                  {p.months.map((m, k) => <td key={k} className={`px-3 py-1 ${key === "stock" && m.short > 0 ? "bg-rose-50 font-bold text-rose-700" : key === "stock" ? "text-emerald-700" : ""}`}>{key === "stock" && m.short > 0 ? `${fmt(m.short)} short` : fmt(Math.round(m[key]))}</td>)}
                </tr>
              )))}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-slate-500">Order = quantity of the production plan (safety and FG stock are already in it). Extra stock = pieces made early for a heavier month. Production stops when nothing more is needed, so no extra stock is built: those people can help on another line. A shortage is carried to the next month.</p>
        </div>
      )}
    </div>
  );
}

/** Is the plan possible? Required OEE at 1, 2, 3 shifts a day against what the line reaches now. */
function TaktOee({ loads, models, made, k, month, days }: { loads: ReturnType<typeof lineLoad>[]; models: LineModel[]; made: Made[]; k: number; month: string; days: number }) {
  return (
    <div className="card p-4">
      <p className="text-sm text-slate-600">
        <b className="text-slate-900">{month}:</b> can each line make its plan? <b>Required OEE</b> must be lower than <b>OEE now</b>.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500">
              <th className="sticky left-0 bg-white py-2 pr-3">Assembly line</th>
              <th className="px-3">OEE now</th>
              {[1, 2, 3].map((s) => <th key={s} className="min-w-32 px-3">{s} shift{s > 1 ? "s" : ""} / day<div className="font-normal normal-case">required OEE · takt time</div></th>)}
              <th className="min-w-44 px-3">Result</th>
            </tr>
          </thead>
          <tbody>
            {loads.map((l) => {
              const need = lineNeed(l, k, days);
              const real = actualOee(l.line, models, made);
              const guess = guessOee(l.line);
              const now = real?.oee ?? guess;
              const fits = (o: number | null) => o !== null && now !== null && o <= now;
              const first = need.find((n) => fits(n.oee));
              const last = need.at(-1);
              const noCt = need.length > 0 && last!.oee === null;
              return (
                <tr key={l.line.id} className="border-t border-slate-100 align-top">
                  <td className="sticky left-0 bg-white py-2.5 pr-3"><span className="font-semibold text-slate-900">{l.line.name}</span><span className="block text-[11px] text-slate-500">{l.line.cycle_time_sec ? `cycle ${l.line.cycle_time_sec} sec` : "no cycle time"}{need.length > 0 && ` · ${fmt(Math.round(l.months[k].qty))} pcs`}</span></td>
                  <td className="px-3 py-2.5">
                    {now === null ? <span className="text-slate-300">—</span> : <b className="text-base tabular-nums text-slate-900">{pct(now)}</b>}
                    {real ? <span className="block text-[11px] font-semibold text-emerald-700">Actual · {real.shifts} shift{real.shifts > 1 ? "s" : ""}{guess !== null && <span className="block font-normal text-slate-400">Andaza was {pct(guess)}</span>}</span> : guess !== null && <span className="block text-[11px] text-amber-800">Andaza (Excel se)</span>}
                  </td>
                  {[0, 1, 2].map((i) => {
                    const n = need[i];
                    return (
                      <td key={i} className="px-3 py-2.5">
                        {!n ? <span className="text-slate-300">—</span> : (
                          <>
                            <span className={`text-base font-bold tabular-nums ${n.oee === null || now === null ? "text-slate-700" : fits(n.oee) ? "text-emerald-700" : "text-rose-700"}`}>{n.oee === null ? "?" : pct(n.oee)}</span>
                            {n.oee !== null && now !== null && <span className={`ml-1.5 text-[11px] font-semibold ${fits(n.oee) ? "text-emerald-700" : "text-rose-700"}`}>{fits(n.oee) ? "OK" : "Not enough"}</span>}
                            <span className="block text-[11px] tabular-nums text-slate-500">1 pc every {fmt1(n.takt)} sec{n.shifts !== i + 1 && ` (${n.shifts} shift)`}</span>
                          </>
                        )}
                      </td>
                    );
                  })}
                  <td className="px-3 py-2.5 text-xs">
                    {!need.length ? <span className="text-slate-400">No plan this month</span>
                      : noCt ? <span className="text-amber-800">Add the cycle time in Lines & models</span>
                      : now === null ? <span className="text-amber-800">Add actual pcs / shift in Lines & models</span>
                      : first ? <span className="font-semibold text-emerald-700">Possible with {first.shifts} shift{first.shifts > 1 ? "s" : ""} / day</span>
                      : <span className="font-semibold text-rose-700">Not possible even with {last!.shifts} shift{last!.shifts > 1 ? "s" : ""} / day: about {fmt(Math.ceil(l.months[k].qty * (1 - now / last!.oee!)))} pcs short</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <details className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
        <summary className="cursor-pointer font-semibold text-slate-800">What these mean</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li><b>Takt time</b> = work time ÷ plan qty: one piece must come out every so many seconds.</li>
          <li><b>Required OEE</b> = plan qty × cycle time ÷ work time: how well the line must run for the plan. Over 100% can never be done.</li>
          <li><b>Andaza (Excel se)</b> = your actual pcs / shift × cycle time ÷ shift time. It is a guess, not a measured OEE.</li>
          <li><b>Actual OEE</b> = OK pieces × cycle time ÷ shift time, from the last 30 days of <Link className="underline" href="/daily">Daily production</Link>. It replaces the andaza by itself as soon as a shift of that line is entered. Each shift entered counts as a full shift.</li>
          <li>Work time here is the full shift (7 h = 25,200 sec), without the 90%: the losses are what OEE measures.</li>
        </ul>
      </details>
    </div>
  );
}

/** The planner's formula, for all lines at once: hours and efficiency can be typed. */
function Formula({ lines, basis, save }: { lines: CapLine[]; basis: Basis; save: Save }) {
  const one = (key: "work_hours" | "efficiency_pct") => (new Set(lines.map((l) => l[key])).size === 1 ? lines[0][key] : null); // null: lines differ
  const h = one("work_hours"), e = one("efficiency_pct");
  const all = (what: string, o: Partial<CapLine>) => save(`${what} for all lines`, () => saveRows("lines", lines.map((l) => ({ ...l, ...o }))));
  const noCt = lines.filter((l) => !l.cycle_time_sec && l.per_shift_capacity > 0);
  const ex = lines.find((l) => l.cycle_time_sec);
  return (
    <div className="w-full border-t border-slate-100 pt-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-sm text-slate-600">
        <b className="text-slate-900">Pcs / shift =</b>
        <Num name="Work hours per shift, all lines" value={h} max={12} onSet={(v) => all("Work hours", { work_hours: v! })} /> hours × 60 × 60 ×
        <Num name="Efficiency %, all lines" value={e} max={100} onSet={(v) => all("Efficiency", { efficiency_pct: v! })} /> %
        {h != null && e != null && <> = <b className="tabular-nums text-slate-900">{fmt(Math.round(h * 36 * e))} sec</b></>} ÷ cycle time
        {ex && <span className="text-xs text-slate-500">· {ex.name}: {fmt(Math.round(ex.work_hours * 36 * ex.efficiency_pct))} ÷ {ex.cycle_time_sec} = <b className="text-slate-700">{fmt(pcsPerShift(ex, null, "cycle"))} pcs</b></span>}
      </div>
      <p className="mt-1.5 text-xs text-slate-500">
        {basis === "actual" ? <b className="text-amber-800">Not used now: “Actual pcs / shift” is chosen above. </b> : noCt.length > 0 && <>No cycle time for {noCt.map((l) => l.name).join(", ")}: their actual pcs / shift are used. </>}
        {(h == null || e == null) && "Lines have different values (see Lines & models); a number typed here sets all of them."}
      </p>
    </div>
  );
}

function Setup({ loads, products, models, loose, save, pending }: { loads: ReturnType<typeof lineLoad>[]; products: P[]; models: LineModel[]; loose: P[]; save: Save; pending: boolean }) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const looseIds = new Set(loose.map((p) => p.id));
  const lineName = new Map(loads.map((l) => [l.line.id, l.line.name]));
  const customers = [...new Set(products.map((p) => p.customer ?? "—"))].sort();
  const noLine = products.filter((p) => !models.some((m) => m.product_id === p.id));
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-500">
        Yellow boxes can be changed and are saved at once. A model on two lines at 100% passes through both; 60% + 40% splits it between them.
        {noLine.length > 0 && <> <b className="text-slate-700">{noLine.length} FGs are on no line yet</b> (marked ● in the lists).</>}
      </p>
      <div className="grid items-start gap-3 lg:grid-cols-2">
        {loads.map(({ line: l, models: ms }) => {
          const setLine = (what: string, o: Partial<CapLine>) => save(`${l.name}: ${what}`, () => saveRows("lines", [{ ...l, ...o }]));
          const eff = actualVsCycle(l);
          return (
            <section key={l.id} className="card p-4">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="font-semibold text-slate-900">{l.name}</h2>
                <span className={`text-xs ${eff && eff > 1 ? "font-semibold text-rose-700" : "text-slate-500"}`}>{eff ? `Cycle time gives ${fmt(pcsPerShift(l, null, "cycle"))} / shift · actual is ${pct(eff)} of it` : "No cycle time"}</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-3">
                <Field label="Actual pcs / shift" value={l.per_shift_capacity} max={100000} zero onSet={(v) => setLine("pcs / shift", { per_shift_capacity: v! })} />
                <Field label="Cycle time (sec)" value={l.cycle_time_sec} max={100000} nullable onSet={(v) => setLine("cycle time", { cycle_time_sec: v })} />
                <Field label="Men / shift" value={l.man_per_shift} max={500} zero onSet={(v) => setLine("men / shift", { man_per_shift: v! })} />
                <Field label="Work hours / shift" value={l.work_hours} max={12} onSet={(v) => setLine("work hours", { work_hours: v! })} />
                <Field label="Efficiency %" value={l.efficiency_pct} max={100} onSet={(v) => setLine("efficiency", { efficiency_pct: v! })} />
                <Field label="Max shifts / day" value={l.max_shifts} max={3} onSet={(v) => setLine("max shifts", { max_shifts: v! })} />
                <Field label="Always runs" value={l.fixed_shifts} max={3} nullable onSet={(v) => setLine("fixed shifts", { fixed_shifts: v })} />
              </div>
              <div className="mt-4 text-xs font-semibold text-slate-500">Models on this line ({ms.length})</div>
              {ms.length > 0 && (
                <div className="mt-1 max-h-72 overflow-auto">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-white text-[10px] uppercase tracking-wide text-slate-400"><tr><th className="py-1 text-left">Model</th><th className="px-1 text-right">Own cycle (sec)</th><th className="px-1 text-right">% here</th><th className="px-1 text-right">Pcs / shift</th><th /></tr></thead>
                    <tbody>
                      {ms.map((m) => {
                        const p = byId.get(m.product_id)!;
                        const other = models.filter((x) => x.product_id === p.id && x.line_id !== l.id).map((x) => lineName.get(x.line_id));
                        const row = { product_id: m.product_id, line_id: m.line_id, share_pct: m.share_pct, cycle_time_sec: m.cycle_time_sec };
                        return (
                          <tr key={p.id} className="border-t border-slate-100">
                            <td className="py-1.5 pr-2"><span className="font-mono font-semibold text-slate-800">{p.code}</span><span className="block max-w-52 truncate text-[11px] text-slate-500" title={p.name}>{p.name}</span>{other.length > 0 && <span className="block text-[11px] text-sky-700">also on {other.join(", ")}</span>}</td>
                            <td className="px-1 text-right"><Num name={`Cycle time of ${p.code}`} value={m.cycle_time_sec} max={100000} nullable onSet={(v) => save(`${p.code}: cycle time`, () => saveRows("line_models", [{ ...row, cycle_time_sec: v }]))} /></td>
                            <td className="px-1 text-right"><Num name={`Share of ${p.code}`} value={m.share_pct} max={100} onSet={(v) => save(`${p.code}: share`, () => saveRows("line_models", [{ ...row, share_pct: v }]))} /></td>
                            <td className="px-1 text-right tabular-nums text-slate-600">{fmt(m.pcs)}</td>
                            <td className="pl-1 text-right"><button type="button" disabled={pending} aria-label={`Take ${p.code} off ${l.name}`} title="Take off this line" className="px-1 text-slate-400 hover:text-rose-600" onClick={() => save(`${p.code} taken off ${l.name}`, () => deleteRows("line_models", [{ product_id: p.id, line_id: l.id }]))}>✕</button></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <select className="input mt-2 w-full py-1.5 text-xs" aria-label={`Add a model to ${l.name}`} value="" disabled={pending} onChange={(e) => { const p = byId.get(e.target.value); if (p) save(`${p.code} on ${l.name}`, () => saveRows("line_models", [{ product_id: p.id, line_id: l.id }])); }}>
                <option value="">+ Add a model to this line…</option>
                {customers.map((c) => (
                  <optgroup key={c} label={c}>
                    {products.filter((p) => (p.customer ?? "—") === c && !ms.some((m) => m.product_id === p.id)).map((p) => <option key={p.id} value={p.id}>{noLine.includes(p) || looseIds.has(p.id) ? "● " : ""}{p.code} · {p.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Tile({ title, big, sub, tone }: { title: string; big: string; sub: string; tone?: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs font-semibold text-slate-500">{title}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${tone ?? "text-slate-900"}`}>{big}</div>
      <div className="text-xs text-slate-500">{sub}</div>
    </div>
  );
}

const Warn = ({ children }: { children: React.ReactNode }) => <div className="rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200">{children}</div>;

type NumProps = { name: string; value: number | null; max: number; zero?: boolean; nullable?: boolean; onSet: (v: number | null) => void };
/** Saved on Enter or when leaving the box; a wrong value goes back to the old one. */
function Num({ name, value, max, zero, nullable, onSet }: NumProps) {
  return (
    <input
      key={String(value)}
      aria-label={name}
      inputMode="decimal"
      defaultValue={value ?? ""}
      placeholder={nullable ? "—" : "0"}
      className="w-20 rounded-lg bg-amber-50 px-2 py-1 text-right text-sm font-semibold tabular-nums text-slate-900 outline-none ring-1 ring-amber-200 focus:ring-2 focus:ring-brand-500"
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      onBlur={(e) => {
        const s = e.target.value.replace(/,/g, "").trim();
        const v = s === "" ? null : Number(s);
        const ok = v === null ? nullable : Number.isFinite(v) && v <= max && (zero ? v >= 0 : v > 0);
        if (!ok) e.target.value = value == null ? "" : String(value);
        else if (v !== value) {
          if (v === null) e.target.value = String(value); // a box with a calculated value shows it again when emptied
          onSet(v);
        }
      }}
    />
  );
}

const Field = ({ label, ...p }: Omit<NumProps, "name"> & { label: string }) => (
  <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-500">{label}<Num name={label} {...p} /></label>
);
