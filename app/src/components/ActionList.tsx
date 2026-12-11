"use client";
import { useState } from "react";
import Link from "next/link";
import type { Alert } from "@/lib/engine";

const AREA_ORDER = ["Capacity", "Material", "Manpower", "BOM", "Masters"];

/** Dashboard action list with filters: area, urgency, month and text search. */
export function ActionList({ alerts, base, months }: { alerts: Alert[]; base: string; months: string[] }) {
  const [area, setArea] = useState("");
  const [level, setLevel] = useState<"" | "red" | "amber">("");
  const [month, setMonth] = useState("");
  const [q, setQ] = useState("");
  const areas = [...new Set(alerts.map((a) => a.area))].sort((a, b) => (AREA_ORDER.indexOf(a) + 99) % 99 - (AREA_ORDER.indexOf(b) + 99) % 99);
  const count = (x: string) => alerts.filter((a) => a.area === x).length;
  const shown = alerts.filter(
    (a) => (!area || a.area === area) && (!level || a.level === level) && (!month || a.text.includes(month)) && (!q || a.text.toLowerCase().includes(q.toLowerCase())),
  );
  const pill = (on: boolean) => `whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium transition ${on ? "bg-brand-800 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`;

  return (
    <section className="card">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-base font-semibold">Action list</h2>
        <span className="chip bg-slate-100 text-slate-600">{shown.length === alerts.length ? `${alerts.length} items` : `${shown.length} of ${alerts.length}`}</span>
      </div>

      <div className="mb-2 flex flex-wrap gap-1.5">
        <button className={pill(!area)} onClick={() => setArea("")}>All {alerts.length}</button>
        {areas.map((x) => (
          <button key={x} className={pill(area === x)} onClick={() => setArea(area === x ? "" : x)}>
            {x} {count(x)}
          </button>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        <select className="input py-1 text-xs" value={level} onChange={(e) => setLevel(e.target.value as typeof level)} aria-label="Urgency">
          <option value="">Any urgency</option>
          <option value="red">Urgent (red)</option>
          <option value="amber">To check (amber)</option>
        </select>
        <select className="input py-1 text-xs" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month">
          <option value="">Any month</option>
          {months.map((m) => <option key={m}>{m}</option>)}
        </select>
        <input className="input min-w-0 flex-1 py-1 text-xs" placeholder="Search line, part, FG…" value={q} onChange={(e) => setQ(e.target.value)} />
        {(area || level || month || q) && (
          <button className="text-xs font-medium text-brand-700 hover:text-brand-900" onClick={() => { setArea(""); setLevel(""); setMonth(""); setQ(""); }}>Clear</button>
        )}
      </div>

      <ul className="max-h-80 space-y-1.5 overflow-auto pr-1 text-sm">
        {shown.slice(0, 300).map((a, i) => (
          <li key={i} className="flex items-start gap-2">
            <span className={`chip mt-0.5 shrink-0 whitespace-nowrap ${a.level === "red" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}>{a.area}</span>
            {a.href ? (
              <Link href={a.href.startsWith("/") ? a.href : `${base}/${a.href}`} className="hover:underline">{a.text}</Link>
            ) : (
              a.text
            )}
          </li>
        ))}
        {!alerts.length && <li className="text-brand-700">All clear: capacity, material and manpower are covered.</li>}
        {alerts.length > 0 && !shown.length && <li className="text-slate-500">Nothing matches these filters.</li>}
      </ul>
    </section>
  );
}
