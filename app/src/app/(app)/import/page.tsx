"use client";
import { useState } from "react";
import Link from "next/link";

export default function ImportPage() {
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ error?: string; planId?: string; report?: string[]; warnings?: string[] } | null>(null);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setRes(null);
    const r = await fetch("/api/import", { method: "POST", body: new FormData(e.currentTarget) });
    setRes(await r.json());
    setBusy(false);
  }
  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="h1">Import from Excel</h1>
      <div className="card space-y-2 text-sm text-slate-700">
        <p>Upload the workbooks exactly as they are today. Columns are recognised by their headings:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li><b>Production Quantity &amp; Manpower Calculation</b>: FG list, customers, sales plan, working days, FG/WIP/line stock, assembly lines with per-shift capacity and shifts, manpower standards, cycle times.</li>
          <li><b>MY-22</b>: BOM (sheet &quot;BOM Comparison&quot;) and child parts with supplier, rate, packing standard, safety days, stock and tentative MRP (sheet &quot;MRP&quot;).</li>
        </ul>
        <p>Masters are added or updated by code (nothing is deleted). BOMs of the FGs in the file are replaced. A new plan is created with the sales plan and stock.</p>
      </div>
      <form onSubmit={submit} className="card space-y-3">
        <input type="file" name="files" accept=".xlsx" multiple required className="block text-sm" />
        <input name="name" className="input w-full" placeholder="Plan name (optional, e.g. Dec-26 Rev00)" />
        <button className="btn-primary" disabled={busy}>{busy ? "Importing… (about a minute)" : "Import"}</button>
      </form>
      {res?.error && <div className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800">{res.error}</div>}
      {res?.planId && (
        <div className="card space-y-2 text-sm">
          <p className="font-medium text-emerald-800">Imported: {res.report?.join(", ")}.</p>
          {!!res.warnings?.length && (
            <ul className="list-disc pl-5 text-amber-800">
              {res.warnings.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          )}
          <Link href={`/plans/${res.planId}`} className="btn-primary">Open the plan</Link>
        </div>
      )}
    </div>
  );
}
