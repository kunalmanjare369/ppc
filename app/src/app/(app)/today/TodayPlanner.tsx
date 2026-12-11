"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveRows } from "@/app/actions";
import { dayPlan, splitShifts, type DayLine } from "@/lib/dayplan";
import type { BomRow } from "@/lib/engine";
import { fmt } from "@/lib/format";

type Fg = { id: string; code: string; name: string; customer: string | null; lineId: string | null; target: number; cover: number | null; monthBalance: number; actual: number };
type PartInfo = { id: string; code: string; name: string; supplier: string | null; stock: number };
type LineInfo = { id: string; name: string; capPerShift: number; menStd: number; defShifts: number };
type Saved = { present?: number; lines?: Record<string, { shifts: number; men: number }>; qty?: Record<string, number>; short?: Record<string, { qty: number; note: string }> } | null;
export type TodayProps = { date: string; planId: string; fgs: Fg[]; bom: BomRow[]; parts: PartInfo[]; lines: LineInfo[]; saved: Saved; prev: Saved };

export function TodayPlanner({ date, planId, fgs, bom, parts, lines, saved, prev }: TodayProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const [dirty, setDirty] = useState(false);
  const src = saved ?? prev; // a new day starts from yesterday's crew, not yesterday's quantities or shortages
  const [present, setPresent] = useState<number>(src?.present ?? 0);
  const [crew, setCrew] = useState<Record<string, { shifts: number; men: number }>>(() =>
    Object.fromEntries(lines.map((l) => [l.id, src?.lines?.[l.id] ?? { shifts: l.defShifts, men: l.defShifts ? l.menStd : 0 }])),
  );
  const [qty, setQty] = useState<Record<string, number>>(saved?.qty ?? {});
  const [short, setShort] = useState<Record<string, { qty: number; note: string }>>(saved?.short ?? {});
  const [addCode, setAddCode] = useState("");
  const touch = () => setDirty(true);

  const partBy = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);
  const lineBy = new Map(lines.map((l) => [l.id, l]));
  const res = useMemo(() => {
    const stock = new Map(parts.map((p) => [p.id, short[p.id] ? short[p.id].qty : p.stock]));
    const dl: DayLine[] = lines.map((l) => ({ id: l.id, capPerShift: l.capPerShift, menStd: l.menStd, ...crew[l.id] }));
    return dayPlan({ fgs, bom, stock, lines: dl, qty: new Map(Object.entries(qty)) });
  }, [fgs, bom, parts, lines, crew, qty, short]);

  // parts holding up today's target, with the FGs they stop
  const blockers = new Map<string, { need: number; have: number; fgs: string[] }>();
  res.fgs.forEach((f) => {
    if (!f.limiting) return;
    const b = blockers.get(f.limiting.partId) ?? { need: 0, have: f.limiting.have, fgs: [] };
    b.need += f.limiting.need;
    b.fgs.push(f.code);
    blockers.set(f.limiting.partId, b);
  });

  // clear-to-build per line: material only (crew and capacity are section 2)
  const ctb = lines
    .map((l) => {
      const mine = res.fgs.filter((f) => f.lineId === l.id && f.target > 0);
      const shortBy = new Map<string, { need: number; have: number }>();
      mine.forEach((f) => {
        if (!f.limiting) return;
        const s = shortBy.get(f.limiting.partId) ?? { need: 0, have: f.limiting.have };
        s.need += f.limiting.need;
        shortBy.set(f.limiting.partId, s);
      });
      return {
        line: l,
        target: mine.reduce((s, f) => s + f.target, 0),
        can: mine.reduce((s, f) => s + Math.min(f.target, f.materialAllows), 0),
        parts: [...shortBy].map(([id, s]) => ({ part: partBy.get(id), short: Math.max(0, s.need - s.have) })).filter((x) => x.short > 0),
      };
    })
    .filter((x) => x.target > 0);

  // crew: per shift
  const running = res.lines.filter((l) => l.shifts > 0);
  const assigned = running.reduce((s, l) => s + l.men, 0);
  const needed = res.lines.reduce((s, l) => s + l.menNeeded, 0);
  const moves: { from: string; to: string; men: number }[] = [];
  {
    const give = res.lines.filter((l) => l.freeMen > 0).map((l) => ({ id: l.id, n: l.freeMen }));
    const take = res.lines.filter((l) => l.freeMen < 0 && l.plan > 0).map((l) => ({ id: l.id, n: -l.freeMen }));
    for (const t of take)
      for (const g of give) {
        const k = Math.min(g.n, t.n);
        if (k <= 0) continue;
        moves.push({ from: g.id, to: t.id, men: k });
        g.n -= k;
        t.n -= k;
      }
  }
  const setLine = (id: string, v: Partial<{ shifts: number; men: number }>) => {
    setCrew((c) => ({ ...c, [id]: { ...c[id], ...v } }));
    touch();
  };
  const move = (from: string, to: string, n: number) => {
    setCrew((c) => ({ ...c, [from]: { ...c[from], men: c[from].men - n }, [to]: { ...c[to], men: c[to].men + n } }));
    touch();
  };

  const addShort = () => {
    const p = parts.find((x) => x.code.toUpperCase() === addCode.trim().toUpperCase());
    if (!p) return setMsg(`Part ${addCode} is not used by any FG planned today.`);
    setShort({ ...short, [p.id]: { qty: 0, note: "Not received" } });
    setAddCode("");
    setMsg("");
    touch();
  };

  const save = () =>
    start(async () => {
      const r = await saveRows("day_plans", [{ prod_date: date, plan_id: planId, data: { present, lines: crew, qty, short }, updated_at: new Date().toISOString() }]);
      setMsg(r.ok ? "Saved" : r.error ?? "Save failed");
      if (r.ok) {
        setDirty(false);
        router.refresh();
      }
    });

  // shift sheets: per running line, FGs in priority order split over its shifts
  const sheets = res.lines
    .filter((l) => l.shifts > 0 && l.plan > 0)
    .map((l) => ({ line: l, shifts: splitShifts(res.fgs.filter((f) => f.lineId === l.id && f.plan > 0).sort((a, b) => a.rank - b.rank), l.capacity, l.shifts) }));
  const day = new Date(date + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
  const shortNote = Object.entries(short).map(([id, s]) => `${partBy.get(id)?.code} (${partBy.get(id)?.supplier ?? "?"}) ${s.note || "short"}`).join("; ");
  const sheetText = (sh: (typeof sheets)[number]) =>
    [
      `*Shift plan ${day} · ${lineBy.get(sh.line.id)?.name}*`,
      ...sh.shifts.map((s) => `Shift ${s.shift} (${sh.line.men} men): ` + (s.items.map((x) => `${x.item.code} × ${x.qty}`).join(", ") || "no plan")),
    ].join("\n");
  const allText = [...sheets.map(sheetText), shortNote && `Material short: ${shortNote}`].filter(Boolean).join("\n\n");
  const share = (t: string) => window.open(`https://wa.me/?text=${encodeURIComponent(t)}`, "_blank", "noopener");
  const copy = async (t: string) => {
    await navigator.clipboard.writeText(t);
    setMsg("Copied: paste it in the supervisors' group");
  };

  const totTarget = res.fgs.reduce((s, f) => s + f.target, 0);
  const totPlan = res.fgs.reduce((s, f) => s + f.plan, 0);
  const totActual = fgs.reduce((s, f) => s + f.actual, 0);
  const sortedLines = [...lines.map((l) => l.id), null];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-4 print:hidden">
        <div className="text-sm">
          Target <b>{fmt(totTarget)}</b> · can plan <b className={totPlan < totTarget ? "text-red-700" : "text-emerald-700"}>{fmt(totPlan)}</b> · actual so far <b>{fmt(totActual)}</b> pcs
        </div>
        <div className="ml-auto flex items-center gap-3">
          {msg && <span className="text-sm text-slate-600">{msg}</span>}
          {dirty && <span className="text-sm text-amber-700">Unsaved</span>}
          <button className="btn" onClick={() => window.print()}>Print for supervisors</button>
          <button className="btn-primary" disabled={!dirty || pending} onClick={save}>{pending ? "Saving…" : "Save today's plan"}</button>
        </div>
      </div>

      {parts.filter((p) => p.stock <= 0).length > parts.length / 2 && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 print:hidden">
          <b>{parts.filter((p) => p.stock <= 0).length} of {parts.length}</b> child parts used today show <b>zero stock</b>, so most FGs look blocked. Update today&apos;s stock first:{" "}
          <a className="font-medium text-brand-700 underline" href={`/plans/${planId}/mrp`}>MRP tab → Upload stock file</a>, save, then come back here.
        </div>
      )}

      {/* 1. Material */}
      <section className="card space-y-3">
        <h2 className="font-semibold">1 · Material shortages today</h2>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <input className="input w-64" list="today-parts" placeholder="Part code the supplier did not send" value={addCode} onChange={(e) => setAddCode(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addShort()} />
          <datalist id="today-parts">{parts.map((p) => <option key={p.id} value={p.code}>{p.name} · {p.supplier ?? ""}</option>)}</datalist>
          <button className="btn" onClick={addShort}>Mark short</button>
          <span className="text-xs text-slate-500">Stock otherwise = Store + Line from the MRP tab. Update it there (or upload the ERP file) each morning.</span>
        </div>
        {Object.keys(short).length > 0 && (
          <table className="text-sm">
            <thead><tr className="text-left text-slate-500"><th className="pr-4">Part</th><th className="pr-4">Supplier</th><th className="pr-4">MRP stock</th><th className="pr-4">Usable today</th><th>Note</th><th /></tr></thead>
            <tbody>
              {Object.entries(short).map(([id, s]) => {
                const p = partBy.get(id);
                return (
                  <tr key={id}>
                    <td className="pr-4" title={p?.name}>{p?.code}</td>
                    <td className="pr-4">{p?.supplier ?? "–"}</td>
                    <td className="pr-4 text-right">{fmt(p?.stock ?? 0)}</td>
                    <td className="pr-4"><input type="number" min={0} className="input w-24 py-0.5" value={s.qty} onChange={(e) => { setShort({ ...short, [id]: { ...s, qty: Math.max(0, Number(e.target.value)) } }); touch(); }} /></td>
                    <td><input className="input w-56 py-0.5" value={s.note} onChange={(e) => { setShort({ ...short, [id]: { ...s, note: e.target.value } }); touch(); }} /></td>
                    <td><button className="text-xs text-red-700 print:hidden" onClick={() => { const n = { ...short }; delete n[id]; setShort(n); touch(); }}>remove</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {ctb.length > 0 && (
          <div className="max-h-72 space-y-1 overflow-auto text-sm print:max-h-none">
            <b>Clear to build, by line:</b>
            {ctb.map((c) => (
              <div key={c.line.id} className={c.can < c.target ? "text-red-800" : "text-emerald-700"}>
                {c.can >= c.target ? "✓" : "✗"} <b>{c.line.name}</b>: can build {fmt(c.can)} of {fmt(c.target)}
                {c.parts.map((p, i) => (
                  <span key={i}>; short <b>{p.part?.code}</b> by {fmt(p.short)} pcs, from {p.part?.supplier ?? "no supplier set"}</span>
                ))}
              </div>
            ))}
          </div>
        )}
        {blockers.size > 0 ? (
          <div className="rounded-md bg-red-50 p-3 text-sm text-red-800">
            <b>Parts stopping today&apos;s target:</b>
            <ul className="mt-1 max-h-60 space-y-0.5 overflow-auto print:max-h-none">
              {[...blockers].map(([id, b]) => {
                const p = partBy.get(id);
                return (
                  <li key={id}>
                    <b>{p?.code}</b> {p?.name} · {p?.supplier ?? "no supplier"}: have {fmt(b.have)}, need {fmt(b.need)} → stops {b.fgs.join(", ")}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <p className="text-sm text-emerald-700">Material covers today&apos;s target for every FG.</p>
        )}
      </section>

      {/* 2. Lines and crew */}
      <section className="card space-y-3">
        <div className="flex flex-wrap items-center gap-4">
          <h2 className="font-semibold">2 · Lines &amp; operators (per shift)</h2>
          <label className="text-sm">
            Operators present per shift{" "}
            <input type="number" min={0} className="input w-20 py-0.5" value={present || ""} placeholder="0" onChange={(e) => { setPresent(Number(e.target.value)); touch(); }} />
          </label>
          <span className="text-sm">
            Assigned <b>{assigned}</b> · needed <b>{needed}</b>
            {present > 0 && <> · <b className={present - assigned < 0 ? "text-red-700" : "text-emerald-700"}>{present - assigned >= 0 ? `${present - assigned} spare` : `${assigned - present} short`}</b></>}
          </span>
        </div>
        {moves.length > 0 && (
          <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
            <b>Suggested operator moves:</b>
            <ul className="mt-1 space-y-1">
              {moves.map((mv, i) => (
                <li key={i} className="flex items-center gap-3">
                  Move <b>{mv.men}</b> from <b>{lineBy.get(mv.from)?.name}</b> → <b>{lineBy.get(mv.to)?.name}</b>
                  <button className="btn py-0.5 print:hidden" onClick={() => move(mv.from, mv.to, mv.men)}>Do it</button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="grid-table w-full">
            <thead>
              <tr>
                <th className="text-left">Line</th>
                <th>Shifts today</th>
                <th>Std men / shift</th>
                <th>Men assigned / shift</th>
                <th>Capacity today</th>
                <th>Planned</th>
                <th>Load</th>
                <th>FGs short of material</th>
                <th>Free (+) / short (−) men</th>
              </tr>
            </thead>
            <tbody>
              {res.lines.map((l) => (
                <tr key={l.id} className={l.shifts > 0 && l.plan === 0 ? "bg-red-50" : ""}>
                  <td>{lineBy.get(l.id)?.name}</td>
                  <td className="num">
                    <select className="input py-0.5" value={l.shifts} onChange={(e) => { const s = Number(e.target.value); setLine(l.id, { shifts: s, men: s && !l.men ? l.menStd : l.men }); }}>
                      {[0, 1, 2, 3].map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </td>
                  <td className="num">{fmt(l.menStd)}</td>
                  <td className="num whitespace-nowrap">
                    <button className="btn px-2 py-0 print:hidden" onClick={() => setLine(l.id, { men: Math.max(0, l.men - 1) })}>−</button>
                    <b className="mx-2">{l.men}</b>
                    <button className="btn px-2 py-0 print:hidden" onClick={() => setLine(l.id, { men: l.men + 1 })}>+</button>
                  </td>
                  <td className="num">{fmt(l.capacity)}</td>
                  <td className="num out">{fmt(l.plan)}</td>
                  <td className={`num ${l.load == null ? "dim" : l.load > 1 ? "bad-bg" : l.load < 0.6 && l.shifts > 0 ? "warn-bg" : ""}`}>{l.load == null ? "–" : `${Math.round(l.load * 100)}%`}</td>
                  <td className={`num ${l.blocked ? "bad" : "dim"}`}>{l.blocked || "–"}</td>
                  <td className={`num ${l.freeMen > 0 ? "good" : l.freeMen < 0 ? "bad" : "dim"}`}>{l.freeMen > 0 ? `+${l.freeMen}` : l.freeMen}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-slate-500">Capacity today = per-shift capacity × shifts × (men assigned ÷ standard men, max 100 %). A line with shifts but nothing planned (red) has its whole crew free to move.</p>
      </section>

      {/* 4 (printed first for the shop floor). Shift sheets */}
      <section className="card space-y-3 print:break-after-page">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-semibold">Shift plan for supervisors · {day}</h2>
          {sheets.length > 0 && (
            <div className="ml-auto flex gap-2 print:hidden">
              <button className="btn" onClick={() => copy(allText)}>Copy all</button>
              <button className="btn" onClick={() => share(allText)}>Share all on WhatsApp</button>
            </div>
          )}
        </div>
        {!sheets.length && <p className="text-sm text-slate-500">Nothing can be planned yet: check material (section 1) and shifts (section 2).</p>}
        <div className="grid gap-3 md:grid-cols-2 print:grid-cols-2">
          {sheets.map((sh) => (
            <div key={sh.line.id} className="rounded-md border border-slate-200 p-3 print:break-inside-avoid">
              <div className="mb-2 flex items-center gap-2">
                <b>{lineBy.get(sh.line.id)?.name}</b>
                <span className="text-xs text-slate-500">{sh.line.men} men / shift · {fmt(sh.line.plan)} pcs</span>
                <button className="ml-auto text-xs text-brand-700 print:hidden" onClick={() => share(sheetText(sh))}>WhatsApp</button>
              </div>
              <table className="w-full text-sm">
                <tbody>
                  {sh.shifts.map((s) => (
                    <tr key={s.shift} className="border-t border-slate-100 align-top">
                      <td className="w-16 py-1 font-semibold">Shift {s.shift}</td>
                      <td className="py-1">
                        {s.items.length ? s.items.map((x, i) => (
                          <div key={i} className="flex justify-between gap-2">
                            <span title={x.item.name}>{i + 1}. {x.item.code}</span>
                            <b>{fmt(x.qty)}</b>
                          </div>
                        )) : <span className="text-slate-400">no plan</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
        {shortNote && <p className="text-sm text-red-700">Material short: {shortNote}</p>}
        <p className="text-xs text-slate-500 print:hidden">Run each shift top to bottom. FGs are in urgency order and run back to back, so each FG needs one setup per day; an FG that continues into the next shift needs no new setup.</p>
      </section>

      {/* 3. FG plan */}
      <section className="card space-y-3">
        <h2 className="font-semibold">3 · What each line makes today</h2>
        <p className="text-xs text-slate-500 print:hidden">
          Order = most urgent first (lowest FG stock days). Target = what is still needed per day to finish this month&apos;s production plan. Change &quot;Plan today&quot; to override; &quot;+ pull forward&quot; uses spare line capacity on FGs that have material.
        </p>
        <div className="overflow-x-auto">
          <table className="grid-table w-full">
            <thead>
              <tr>
                <th className="text-left">#</th>
                <th className="text-left">FG</th>
                <th className="text-left">Customer</th>
                <th>Stock days</th>
                <th>Target today</th>
                <th>Material allows</th>
                <th>Plan today</th>
                <th>Short</th>
                <th className="text-left">Stopped by</th>
                <th className="print:hidden">Pull forward</th>
                <th>Actual</th>
              </tr>
            </thead>
            {sortedLines.map((lid) => {
              const rows = res.fgs.filter((f) => f.lineId === lid).sort((a, b) => a.rank - b.rank);
              if (!rows.length) return null;
              return (
                <tbody key={lid ?? "none"}>
                  <tr><td colSpan={11} className="bg-slate-50 font-semibold">{lid ? lineBy.get(lid)?.name : "No line assigned"}</td></tr>
                  {rows.map((f) => {
                    const lim = f.limiting && partBy.get(f.limiting.partId);
                    const actual = fgs.find((x) => x.id === f.id)?.actual ?? 0;
                    return (
                      <tr key={f.id}>
                        <td className="dim">{f.rank}</td>
                        <td title={f.name}>{f.code}<div className="max-w-56 truncate text-[11px] text-slate-500">{f.name}</div></td>
                        <td>{f.customer ?? "–"}</td>
                        <td className={`num ${f.cover != null && f.cover < 3 ? "bad" : ""}`}>{f.cover ?? "–"}</td>
                        <td className="num">{fmt(f.target)}</td>
                        <td className={`num ${f.short ? "bad-bg" : ""}`}>{Number.isFinite(f.materialAllows) ? fmt(f.materialAllows) : <span className="dim" title="No BOM">no BOM</span>}</td>
                        <td className="num">
                          <input
                            type="number"
                            min={0}
                            className={`input w-20 py-0.5 text-right ${f.id in qty ? "border-brand-400 bg-brand-50" : ""}`}
                            value={f.plan}
                            onChange={(e) => { setQty({ ...qty, [f.id]: Math.max(0, Number(e.target.value)) }); touch(); }}
                          />
                          {f.id in qty && <button className="ml-1 text-[11px] text-brand-700 print:hidden" onClick={() => { const n = { ...qty }; delete n[f.id]; setQty(n); touch(); }}>auto</button>}
                        </td>
                        <td className={`num ${f.short ? "bad" : "dim"}`}>{f.short ? fmt(f.short) : "–"}</td>
                        <td className="text-xs">{lim ? <span className="bad">{lim.code} · {lim.supplier ?? "?"}</span> : ""}</td>
                        <td className="num print:hidden">
                          {f.pullForward > 0 && <button className="btn py-0.5 text-xs" onClick={() => { setQty({ ...qty, [f.id]: f.plan + f.pullForward }); touch(); }}>+{fmt(f.pullForward)}</button>}
                        </td>
                        <td className={`num ${actual && actual < f.plan ? "warn-bg" : actual ? "good-bg" : "dim"}`}>{actual ? fmt(actual) : "–"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              );
            })}
          </table>
        </div>
        <p className="text-xs text-slate-500">Actual comes from Daily production entries for this date. Shared parts go to the most urgent FG first.</p>
      </section>
    </div>
  );
}
