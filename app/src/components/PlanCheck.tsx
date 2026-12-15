"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveRows } from "@/app/actions";
import { Num } from "@/components/Num";
import { fmt } from "@/lib/format";
import { lineDay, lineMonth, type DayData, type DayMark, type DayRow, type MonthRow, type Verdict } from "@/lib/daycheck";

const WORD: Record<Verdict, [string, string]> = {
  ok: ["OK", "bg-emerald-100 text-emerald-800"],
  short: ["▼ Made less", "bg-rose-100 text-rose-800"],
  over: ["▲ Made more", "bg-amber-100 text-amber-900"],
  extra: ["● Not in plan", "bg-amber-100 text-amber-900"],
};
const REASONS = ["Material short", "Machine breakdown", "Men absent", "Model change took long", "Quality problem", "Customer urgent order", "Wrong model run", "Power cut"];
const diff = (a: number, b: number) => `${a > b ? "+" : a < b ? "−" : ""}${fmt(Math.abs(a - b))}${b > 0 && a !== b ? ` (${a < b ? "−" : "+"}${Math.abs(((a - b) / b) * 100).toFixed(1)}%)` : ""}`;
const nice = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

type Props = { d: DayData; only?: string; popup?: boolean; onDate?: (date: string) => void; onLimits?: (o: { under_pct?: number; over_pct?: number }) => void };

/** What was decided against what was made, per line and model. popup: one day, only lines with entries (only: one line). */
export function PlanCheck({ d, only, popup, onDate, onLimits }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  const [view, setView] = useState<"day" | "month">("day");
  const name = new Map(d.products.map((p) => [p.id, p]));
  const month = view === "month";

  const all = d.lines.filter((l) => !only || l.id === only).map((l) => ({ day: lineDay(d, l, d.date), mon: lineMonth(d, l) }));
  const shown = all.filter((x) => (popup ? x.day.entered : (month ? x.mon : x.day).rows.length > 0));
  const idle = popup ? [] : all.filter((x) => !shown.includes(x)).map((x) => x.day.line.name);
  const open = new Map<string, number>();
  if (!popup) for (const x of all) for (const o of x.mon.open) open.set(o.date, (open.get(o.date) ?? 0) + o.n);
  const noLine = d.made.filter((e) => !e.line_id && e.prod_date === d.date).length;
  const limit = (k: "under_pct" | "over_pct") => (new Set(d.lines.map((l) => Number(l[k]))).size === 1 ? Number(d.lines[0][k]) : null);

  // only the changed column is sent, so two quick edits of one row do not undo each other
  const mark = (line_id: string, product_id: string, o: Partial<DayMark>) =>
    start(async () => {
      const res = await saveRows("day_checks", [{ prod_date: d.date, line_id, product_id, ...o }]);
      setErr(res.ok ? "" : res.error ?? "Not saved");
      if (res.ok) router.refresh();
    });

  const note = (line_id: string, r: DayRow, k: "reason" | "action", label: string) => (
    <input
      key={r.mark?.[k] ?? ""}
      aria-label={`${label} ${name.get(r.product_id)?.code}`}
      list={k === "reason" ? "day-reasons" : undefined}
      defaultValue={r.mark?.[k] ?? ""}
      maxLength={300}
      placeholder="Write here…"
      className={`w-full min-w-40 rounded-lg px-2 py-1 text-sm outline-none ring-1 focus:ring-2 focus:ring-brand-500 ${r.mark?.[k] ? "bg-white ring-slate-200" : "bg-rose-50 ring-rose-300"}`}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
      onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== (r.mark?.[k] ?? null)) mark(line_id, r.product_id, { [k]: v }); }}
    />
  );

  return (
    <div className="space-y-3">
      {popup ? (
        <div>
          <h2 className="text-lg font-bold text-slate-900">Plan and production: {nice(d.date)}</h2>
          <p className="text-sm text-slate-500">Jo decide kiya tha aur jo bana. Write why it happened and what you will do.</p>
        </div>
      ) : (
        <div className="card flex flex-wrap items-end gap-x-6 gap-y-3 p-4">
          <label className="text-xs font-semibold text-slate-500">Date<input type="date" className="input mt-1 block" defaultValue={d.date} key={d.date} onChange={(e) => { if (/^20\d\d-/.test(e.target.value)) onDate?.(e.target.value); }} /></label>
          <div className="flex gap-1 rounded-xl bg-slate-200/60 p-1" role="group" aria-label="Period">
            {(["day", "month"] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${view === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>{v === "day" ? "This day" : "Month so far"}</button>)}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <b className="text-slate-900">OK if</b> up to <Num name="Made less, allowed %" value={limit("under_pct")} max={100} zero onSet={(v) => onLimits?.({ under_pct: v! })} /> % less or <Num name="Made more, allowed %" value={limit("over_pct")} max={100} zero onSet={(v) => onLimits?.({ over_pct: v! })} /> % more
          </div>
          <p className="w-full text-xs text-slate-500">
            Plan of a day = month&apos;s production plan ÷ {d.wd} working days. If you run another model on a day, type that day&apos;s plan in the yellow box.{" "}
            {!d.planSaved && <b className="text-amber-800">This month&apos;s production plan is not saved yet: save it in Production planning, else the plan here moves with every new schedule.</b>}
          </p>
        </div>
      )}

      {open.size > 0 && (
        <div className="rounded-xl bg-rose-50 px-4 py-2.5 text-sm text-rose-900 ring-1 ring-rose-200">
          <b>Reason and countermeasure not written yet:</b>{" "}
          {[...open].sort().map(([x, n]) => <button key={x} type="button" className="mr-2 font-semibold underline" onClick={() => { setView("day"); if (x !== d.date) onDate?.(x); }}>{nice(x)} ({n})</button>)}
        </div>
      )}
      {noLine > 0 && <div className="rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200">{noLine} entries of this day have no line, so they are not checked here. Choose the line in Daily production.</div>}
      {err && <p role="alert" className="text-sm font-medium text-rose-700">Error: {err}</p>}
      <datalist id="day-reasons">{REASONS.map((r) => <option key={r} value={r} />)}</datalist>

      {shown.map(({ day, mon }) => {
        const x = month ? mon : day;
        const rows: (DayRow | MonthRow)[] = x.rows;
        const bad = rows.filter((r) => r.verdict !== "ok");
        const code = (r: DayRow) => name.get(r.product_id)?.code ?? "?";
        return (
          <section key={x.line.id} className={popup ? "rounded-xl border border-slate-200 p-3" : "card p-4"} aria-busy={pending}>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h3 className="font-semibold text-slate-900">{x.line.name}</h3>
              <span className="text-sm tabular-nums text-slate-600">Plan {fmt(x.plan)} · Made {x.entered ? `${fmt(x.made)} · ${diff(x.made, x.plan)}` : "—"}</span>
              {month && <span className="text-xs text-slate-500">{mon.days} day{mon.days === 1 ? "" : "s"} entered</span>}
              {!x.entered && <span className="chip bg-slate-100 text-slate-500">Production not entered yet</span>}
              {x.entered && !bad.length && <span className="chip bg-emerald-100 text-emerald-800">OK</span>}
            </div>
            {x.swapped ? (
              <p role="alert" className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-900"><b>Wrong mix: the total is right, but the models are not.</b> {bad.map((r) => `${code(r)}: plan ${fmt(r.plan)}, made ${fmt(r.made)}`).join(" · ")}</p>
            ) : x.verdict === "short" ? (
              <p role="alert" className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-900"><b>Plan not met:</b> {fmt(x.plan - x.made)} pcs less than decided.</p>
            ) : x.entered && bad.length > 0 && (
              <p role="alert" className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900"><b>Plan not followed:</b> {bad.map((r) => `${code(r)} ${diff(r.made, r.plan)}`).join(" · ")}</p>
            )}
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs text-slate-600">
                    <th className="py-1.5 pr-3">Model</th><th className="px-2 text-right">{month ? "Plan so far" : "Plan this day"}</th><th className="px-2 text-right">Made</th><th className="px-2 text-right">Difference</th><th className="px-2">Check</th>
                    {month ? <><th className="px-2 text-right">Plan, full month</th><th className="px-2 text-right">Left to make</th></> : <><th className="px-2">Why? <span className="font-normal">kyun hua</span></th><th className="px-2">Countermeasure <span className="font-normal">kya karenge</span></th></>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.product_id} className="border-t border-slate-100">
                      <td className="py-1.5 pr-3"><span className="font-mono text-xs font-semibold text-slate-800">{code(r)}</span><span className="block max-w-56 truncate text-[11px] text-slate-500" title={name.get(r.product_id)?.name}>{name.get(r.product_id)?.name}</span></td>
                      <td className="px-2 text-right tabular-nums">
                        {month || popup ? fmt(r.plan) : <Num name={`Plan of ${code(r)}`} value={r.plan} max={1e6} zero nullable onSet={(v) => mark(x.line.id, r.product_id, { plan_qty: v })} />}
                        {r.typed && !popup && <button type="button" className="block w-full text-right text-[11px] text-slate-500 underline" onClick={() => mark(x.line.id, r.product_id, { plan_qty: null })}>↩ Undo</button>}
                      </td>
                      <td className="px-2 text-right font-semibold tabular-nums">{x.entered ? fmt(r.made) : "—"}</td>
                      <td className="whitespace-nowrap px-2 text-right tabular-nums">{x.entered ? diff(r.made, r.plan) : "—"}</td>
                      <td className="whitespace-nowrap px-2">{x.entered ? <span className={`chip ${WORD[r.verdict][1]}`}>{WORD[r.verdict][0]}</span> : <span className="text-slate-300">—</span>}</td>
                      {"left" in r ? <><td className="px-2 text-right tabular-nums">{fmt(r.month)}</td><td className="px-2 text-right tabular-nums">{fmt(r.left)}</td></>
                        : r.verdict === "ok" ? <><td className="px-2 text-slate-300">—</td><td className="px-2 text-slate-300">—</td></>
                        : <><td className="px-2 py-1">{note(x.line.id, r, "reason", "Why")}</td><td className="px-2 py-1">{note(x.line.id, r, "action", "Countermeasure")}</td></>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
      {!shown.length && <p className="text-sm text-slate-500">No plan and no production for this {month ? "month" : "day"}.</p>}
      {idle.length > 0 && <p className="text-xs text-slate-500">No plan: {idle.join(", ")}.{!month && " Sundays and holidays have no plan."}</p>}
    </div>
  );
}
