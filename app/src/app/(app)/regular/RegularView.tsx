"use client";
// Regular parts: in the customer schedules, already linked to our FG, never sent to R&D. Here: their info and the customer PO.
import { Fragment, useState } from "react";
import { latestDemand, locationName, partKey } from "@/lib/demand";
import { ymOf, ymLabel } from "@/lib/mail-schedule";
import { fmt } from "@/lib/format";
import type { DemandData } from "@/lib/data";
import { PoBox, type Po } from "../rnd/PoBox";
import { EbomUpload, type Fg } from "../rnd/EbomUpload";
import type { PartLite } from "@/components/ChildPartsEditor";

const MONTHS = 4;

export function RegularView({ data, pos, hasAi, fgs, parts: childParts }: { data: DemandData; pos: Po[]; hasAi: boolean; fgs: Fg[]; parts: PartLite[] }) {
  const bomOf = new Map(fgs.map((f) => [f.id, f.bom]));
  const [cust, setCust] = useState("");
  const [q, setQ] = useState("");
  const [only, setOnly] = useState<"" | "nopo">("");
  const [mf, setMf] = useState(""); // model filter: a part name (customer's description or our FG name)
  const [view, setView] = useState<"detail" | "list">("detail");
  const nowM = ymOf(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }));
  const months = Array.from({ length: MONTHS }, (_, i) => nowM + i);
  const custName = new Map(data.customers.map((c) => [c.id, c.name]));
  const locName = new Map(data.locations.map((l) => [l.id, locationName(l)]));
  const fg = new Map(data.products.map((p) => [p.id, p]));
  const link = new Map(data.links.map((l) => [l.customer_id + "|" + partKey(l.customer_part_no), l]));

  // one row per customer part (all delivery locations together)
  const parts = new Map<string, { customer_id: string; no: string; desc: string; product_id: string; locs: Set<string>; qty: Map<number, number>; received: string }>();
  for (const d of latestDemand(data.schedules, data.lines)) {
    const l = link.get(d.customer_id + "|" + partKey(d.part));
    if (!l?.product_id || l.rnd_sent_on) continue; // not linked yet, or an R&D part
    const k = d.customer_id + "|" + partKey(d.part);
    let p = parts.get(k);
    if (!p) parts.set(k, (p = { customer_id: d.customer_id, no: l.customer_part_no, desc: l.description || d.desc, product_id: l.product_id, locs: new Set(), qty: new Map(), received: d.received_on }));
    p.locs.add(locName.get(d.location_id) ?? "");
    for (const [m, c] of d.cells) {
      const ym = ymOf(m);
      if (ym >= nowM && ym < nowM + MONTHS) p.qty.set(ym, (p.qty.get(ym) ?? 0) + c.qty);
    }
    if (d.received_on > p.received) p.received = d.received_on;
  }
  const posOf = (customer_id: string, no: string) => pos.filter((p) => p.customer_id === customer_id && partKey(p.customer_part_no) === partKey(no));
  const all = [...parts.values()].sort((a, b) => (custName.get(a.customer_id) ?? "").localeCompare(custName.get(b.customer_id) ?? "") || a.no.localeCompare(b.no));
  const withPo = all.filter((p) => posOf(p.customer_id, p.no).length).length;
  const s = q.trim().toLowerCase();
  const nm = (x: string | null | undefined) => (x ?? "").trim().replace(/\s+/g, " ").toUpperCase();
  const names = (p: (typeof all)[number]) => [p.desc, fg.get(p.product_id)?.name];
  // the Model dropdown: part names of the chosen customer, with how many parts carry each
  const models = new Map<string, { label: string; n: number }>();
  for (const p of all.filter((p) => !cust || p.customer_id === cust))
    [...new Set(names(p).map(nm).filter(Boolean))].forEach((k) => models.set(k, { label: models.get(k)?.label ?? names(p).find((x) => nm(x) === k)!.trim(), n: (models.get(k)?.n ?? 0) + 1 }));
  const modelList = [...models].sort((a, b) => a[1].label.localeCompare(b[1].label));
  const rows = all.filter((p) =>
    (!cust || p.customer_id === cust) &&
    (!mf || names(p).some((x) => nm(x) === mf)) &&
    (!only || !posOf(p.customer_id, p.no).length) &&
    (!s || [p.no, p.desc, fg.get(p.product_id)?.code, fg.get(p.product_id)?.name].some((x) => x?.toLowerCase().includes(s))));
  const custs = [...new Set(all.map((p) => p.customer_id))];

  return (
    <div className="space-y-4">
      <datalist id="part-list">
        {childParts.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
      </datalist>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="card p-4"><div className="text-xs text-slate-500">Regular parts</div><div className="text-2xl font-bold text-slate-900">{all.length}</div></div>
        <div className="card p-4"><div className="text-xs text-slate-500">With customer PO</div><div className="text-2xl font-bold text-emerald-700">{withPo}</div></div>
        <button type="button" className={"card p-4 text-left " + (only ? "ring-2 ring-rose-300" : "")} onClick={() => setOnly(only ? "" : "nopo")}>
          <div className="text-xs text-slate-500">PO not added yet {only ? "(showing only these)" : "(click to show)"}</div>
          <div className="text-2xl font-bold text-rose-700">{all.length - withPo}</div>
        </button>
      </div>

      <div className="card flex flex-wrap items-end gap-3 p-4">
        <label className="space-y-1 text-xs font-medium text-slate-600">
          Customer
          <select className="input" value={cust} onChange={(e) => { setCust(e.target.value); setMf(""); }}>
            <option value="">All customers ({all.length})</option>
            {custs.map((c) => <option key={c} value={c}>{custName.get(c)} ({all.filter((p) => p.customer_id === c).length})</option>)}
          </select>
        </label>
        <label className="space-y-1 text-xs font-medium text-slate-600">
          Model
          <select className="input block min-w-72 max-w-md" value={mf} onChange={(e) => setMf(e.target.value)}>
            <option value="">All models ({modelList.length})</option>
            {modelList.map(([k, m]) => <option key={k} value={k}>{m.label} ({m.n})</option>)}
          </select>
        </label>
        <label className="min-w-60 flex-1 space-y-1 text-xs font-medium text-slate-600">
          Search
          <input className="input w-full" placeholder="Customer part no., our FG, name…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        {(cust || mf || q) && <button type="button" className="btn" onClick={() => { setCust(""); setMf(""); setQ(""); }}>Show all</button>}
        <div className="space-y-1 text-xs font-medium text-slate-600">
          View
          <div className="flex rounded-xl bg-slate-100 p-1">
            {(["detail", "list"] as const).map((v) => (
              <button key={v} type="button" onClick={() => setView(v)}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${view === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}>
                {v === "detail" ? "▤ Detailed" : "☰ List"}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="card overflow-hidden">
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-2">Customer part no.</th>
                  <th className="px-3 py-2">Our FG</th>
                  {months.map((m) => <th key={m} className="px-3 py-2 text-right">{ymLabel(m)}</th>)}
                  {view === "list" && <><th className="px-3 py-2">Customer PO</th><th className="px-3 py-2">BOM</th><th /></>}
                </tr>
              </thead>
              <tbody>
                {rows.map((p, i) => {
                  const f = fg.get(p.product_id);
                  const dev = !!f && /^'?RFG/i.test(f.code);
                  return (
                    <Fragment key={p.customer_id + p.no}>
                      {(i === 0 || rows[i - 1].customer_id !== p.customer_id) && (
                        <tr><td colSpan={2 + MONTHS + (view === "list" ? 3 : 0)} className="border-t border-slate-200 bg-slate-50 px-5 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">{custName.get(p.customer_id)} · {rows.filter((x) => x.customer_id === p.customer_id).length}</td></tr>
                      )}
                      <tr className="border-t border-slate-100">
                        <td className="px-5 py-2">
                          <span className="rounded-lg bg-sky-50 px-2 py-0.5 font-mono text-xs font-semibold text-sky-800 ring-1 ring-sky-200">{p.no}</span>
                          <div className="mt-1 text-xs text-slate-600">{p.desc}</div>
                          <div className="text-[11px] text-slate-400">→ {[...p.locs].filter(Boolean).join("; ")} · schedule {p.received.split("-").reverse().join(".")}</div>
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-mono text-xs font-semibold">{f?.code ?? "—"}</div>
                          <div className="text-xs text-slate-600">{f?.name}</div>
                          {f && <span className={"chip mt-0.5 " + (dev ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-700")}>{dev ? "RFG · development" : "FG · mass production"}</span>}
                        </td>
                        {months.map((m) => <td key={m} className="px-3 py-2 text-right tabular-nums">{p.qty.get(m) ? fmt(p.qty.get(m)) : <span className="text-slate-300">—</span>}</td>)}
                        {view === "list" && (() => {
                          const po = posOf(p.customer_id, p.no)[0]; // newest first
                          const bom = bomOf.get(p.product_id) ?? 0;
                          return (
                            <>
                              <td className="whitespace-nowrap px-3 py-2 text-xs">{po ? <span className="text-emerald-700">{po.po_no}{po.rate != null ? ` · ${po.currency === "INR" ? "₹" : po.currency + " "}${po.rate}` : ""}</span> : <span className="chip bg-rose-100 text-rose-700">No PO</span>}</td>
                              <td className="whitespace-nowrap px-3 py-2 text-xs">{bom ? `${bom} parts` : <span className="chip bg-rose-100 text-rose-700">BOM missing</span>}</td>
                              <td className="px-3 py-2 text-right"><button type="button" className="btn whitespace-nowrap py-1 text-xs" onClick={() => { setCust(p.customer_id); setMf(nm(p.desc || f?.name)); setQ(""); setView("detail"); }}>Details →</button></td>
                            </>
                          );
                        })()}
                      </tr>
                      {view === "detail" && <tr>
                        <td colSpan={2 + MONTHS} className="px-5 pb-3 pt-0">
                          <div className="flex flex-wrap items-start gap-3 rounded-xl bg-slate-50 px-3 py-2">
                            <span className="pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Customer PO</span>
                            <div className="min-w-0 flex-1"><PoBox customerId={p.customer_id} custPartNo={p.no} pos={posOf(p.customer_id, p.no)} hasAi={hasAi} stage={dev ? "dev" : "mass"} /></div>
                          </div>
                          <div className="mt-2 flex flex-wrap items-start gap-3 rounded-xl bg-slate-50 px-3 py-2">
                            <span className="pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">EBOM</span>
                            <div className="min-w-0 flex-1">
                              <EbomUpload data={data} fgs={fgs} parts={childParts} hasAi={hasAi} pos={pos} target={{ customer_id: p.customer_id, no: p.no }}
                                label={bomOf.get(p.product_id) ? "⬆ Upload EBOM" : "⬆ Upload EBOM (BOM missing)"}
                                hint={bomOf.get(p.product_id) ? `BOM in our system: ${bomOf.get(p.product_id)} parts. Upload to replace it if something is missing or wrong.` : "No BOM in our system for this part yet: upload R&D's EBOM to add it."} />
                            </div>
                          </div>
                        </td>
                      </tr>}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-5 py-6 text-sm text-slate-500">{all.length ? "No part matches the filter." : "No regular parts yet. Upload a customer schedule: its parts already linked to our FG show here."}</p>
        )}
      </div>
    </div>
  );
}
