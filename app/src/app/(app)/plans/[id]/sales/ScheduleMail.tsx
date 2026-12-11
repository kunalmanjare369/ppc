"use client";
import { useMemo, useState, useTransition } from "react";
import type { Product, PlanProduct } from "@/lib/engine";
import { parseMailSchedule, matchProduct } from "@/lib/mail-schedule";
import { rememberCustomerParts } from "@/app/actions";
import { fmt } from "@/lib/format";

type Props = {
  products: Product[];
  rows: PlanProduct[];
  startMonth: string;
  monthLabels: string[];
  onApply: (changes: Map<string, Partial<PlanProduct>>, note: string) => void;
  onClose: () => void;
};

/** Customer schedule pasted straight from the e-mail -> sales plan. Nothing is saved until Save changes. */
export function ScheduleMail({ products, rows, startMonth, monthLabels, onApply, onClose }: Props) {
  const n = monthLabels.length;
  const [text, setText] = useState("");
  const [cust, setCust] = useState("");
  const [pick, setPick] = useState<Record<number, string>>({}); // row -> product id ("" = skip)
  const [pending, start] = useTransition();
  const customers = [...new Set(products.map((p) => p.customer ?? ""))].filter(Boolean).sort();
  const pool = cust ? products.filter((p) => p.customer === cust) : products;

  const sched = useMemo(() => (text.trim() ? parseMailSchedule(text, startMonth, n) : null), [text, startMonth, n]);
  const matches = useMemo(() => sched?.rows.map((r) => matchProduct(r.part, pool) ?? matchProduct(r.part, products)) ?? [], [sched, pool, products]);
  const chosen = (i: number) => (i in pick ? pick[i] : matches[i]?.id ?? "");
  const current = new Map(rows.map((r) => [r.product_id, r]));
  const name = new Map(products.map((p) => [p.id, p]));
  const usedMonths = (sched?.months ?? []).filter((m) => m.index != null).map((m) => m.index!);

  // new sales per FG (two customer part nos on one FG are added together)
  const next = new Map<string, number[]>();
  sched?.rows.forEach((r, i) => {
    const id = chosen(i);
    if (!id) return;
    const base = next.get(id) ?? [...(current.get(id)?.sales ?? Array(n).fill(0))];
    const firstForFg = !next.has(id);
    r.qty.forEach((q, k) => {
      if (q == null) return;
      base[k] = firstForFg ? q : base[k] + q;
    });
    next.set(id, base);
  });
  const changedFgs = [...next].filter(([id, s]) => s.some((v, k) => v !== (current.get(id)?.sales[k] ?? 0))).length;
  const unmatched = sched?.rows.filter((_, i) => !chosen(i)).length ?? 0;

  const apply = () =>
    start(async () => {
      const learn = sched!.rows
        .map((r, i) => ({ id: chosen(i), customer_part_no: r.part }))
        .filter((x) => x.id && name.get(x.id)?.customer_part_no?.toUpperCase() !== x.customer_part_no.toUpperCase());
      if (learn.length) await rememberCustomerParts(learn);
      onApply(new Map([...next].map(([id, sales]) => [id, { sales }])), `Schedule from mail: ${changedFgs} FGs changed. Check the yellow cells, then press Save changes.`);
    });

  return (
    <div className="card mb-3 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Paste customer schedule from e-mail</h2>
        <button className="btn" onClick={onClose}>Close</button>
      </div>
      <p className="muted text-sm">
        Open the customer&apos;s mail, select from <b>Dear …</b> down to the end of the table (selecting the whole mail is fine), copy and paste here. Only the newest table is read; the older mails quoted below are ignored.
        Customer part numbers are matched to your FGs and remembered, so next month it is automatic.
      </p>
      <div className="flex flex-wrap gap-3">
        <select className="input" value={cust} onChange={(e) => { setCust(e.target.value); setPick({}); }}>
          <option value="">Customer: any</option>
          {customers.map((c) => <option key={c}>{c}</option>)}
        </select>
        {text && <button className="btn" onClick={() => { setText(""); setPick({}); }}>Clear</button>}
      </div>
      <textarea className="input h-40 w-full font-mono text-xs" placeholder="Paste the mail here…" value={text} onChange={(e) => { setText(e.target.value); setPick({}); }} />

      {sched && (
        <div className="space-y-2 text-sm">
          {sched.warnings.map((w, i) => <p key={i} className="text-amber-700">{w}</p>)}
          {sched.rows.length > 0 && (
            <>
              <p>
                <b>{sched.rows.length}</b> lines read for {sched.months.map((m) => m.label).join(", ")} · <b>{changedFgs}</b> FGs will change
                {unmatched > 0 && <span className="text-red-700"> · {unmatched} not matched to an FG (choose below or they are skipped)</span>}
              </p>
              <div className="overflow-x-auto">
                <table className="text-xs">
                  <thead>
                    <tr className="text-left text-slate-500">
                      <th className="px-2 py-1">Customer part</th>
                      <th className="px-2 py-1">Mail description</th>
                      <th className="px-2 py-1">Our FG</th>
                      {usedMonths.map((k) => <th key={k} className="px-2 py-1 text-right">{monthLabels[k]}<div className="font-normal">now → mail</div></th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {sched.rows.map((r, i) => {
                      const id = chosen(i);
                      const m = matches[i];
                      const status = !id ? "bad-bg" : pick[i] !== undefined || m?.sure ? "" : "warn-bg";
                      return (
                        <tr key={i} className="border-t border-slate-100">
                          <td className="px-2 py-1 font-mono">{r.part}{r.cutoff && <span className="chip ml-1 bg-red-50 text-red-700">cut-off</span>}</td>
                          <td className="max-w-64 truncate px-2 py-1" title={r.desc}>{r.desc}</td>
                          <td className="px-2 py-1">
                            <select className={`input w-72 py-0.5 text-xs ${status}`} value={id} onChange={(e) => setPick({ ...pick, [i]: e.target.value })}>
                              <option value="">— skip / not ours —</option>
                              {(id && !pool.some((p) => p.id === id) ? [name.get(id)!, ...pool] : pool).map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
                            </select>
                            <div className="text-[11px] text-slate-500">{!id ? "not found: choose the FG once" : m?.sure && pick[i] === undefined ? "remembered" : pick[i] === undefined ? "suggested: please check" : "will be remembered"}</div>
                          </td>
                          {usedMonths.map((k) => {
                            const now = id ? current.get(id)?.sales[k] ?? 0 : null;
                            const q = r.qty[k];
                            return (
                              <td key={k} className={`px-2 py-1 text-right ${q != null && now != null && q !== now ? "warn-bg" : ""}`}>
                                {now == null ? "" : fmt(now)} → <b>{q == null ? "–" : fmt(q)}</b>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <button className="btn-primary" disabled={!next.size || pending} onClick={apply}>
                {pending ? "Filling…" : `Fill sales plan (${next.size} FGs)`}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
