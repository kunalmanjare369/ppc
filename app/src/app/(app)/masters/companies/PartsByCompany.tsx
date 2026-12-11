"use client";
import { useMemo, useState } from "react";
import { fgStage } from "@/lib/ebom";

export type Part = {
  id: string; code: string; name: string; customer: string | null; active: boolean; description: string | null;
  mfr_part_no: string | null; supplier: string | null; dev_no: string | null; prod_no: string | null; added_on: string | null; bom: number;
};
export type Link = { customer_id: string; customer_part_no: string; product_id: string; description: string | null };
type Row = { key: string; company: string; custNo: string | null; custDesc: string | null; p: Part };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export function PartsByCompany({ customers, links, parts }: { customers: { id: string; name: string }[]; links: Link[]; parts: Part[] }) {
  const [co, setCo] = useState("");
  const [q, setQ] = useState("");

  // a part belongs to the company it is linked to (their part no. = ours); unlinked parts go by the customer on the product
  const rows = useMemo(() => {
    const out: Row[] = [];
    const byNorm = new Map(customers.map((c) => [norm(c.name), c]));
    const custById = new Map(customers.map((c) => [c.id, c]));
    for (const p of parts) {
      const ls = links.filter((l) => l.product_id === p.id);
      if (ls.length) for (const l of ls) out.push({ key: l.customer_id, company: custById.get(l.customer_id)?.name ?? "?", custNo: l.customer_part_no, custDesc: l.description, p });
      else {
        const c = p.customer ? byNorm.get(norm(p.customer)) : undefined;
        out.push({ key: c?.id ?? "t:" + (p.customer?.trim().toUpperCase() || "—"), company: c?.name ?? (p.customer?.trim() || "No company"), custNo: null, custDesc: null, p });
      }
    }
    return out.sort((a, b) => a.company.localeCompare(b.company) || Number(!a.custNo) - Number(!b.custNo) || a.p.code.localeCompare(b.p.code));
  }, [customers, links, parts]);

  const companies = useMemo(() => {
    const m = new Map<string, { key: string; name: string; n: number }>();
    rows.forEach((r) => {
      const c = m.get(r.key) ?? { key: r.key, name: r.company, n: 0 };
      c.n++;
      m.set(r.key, c);
    });
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [rows]);

  const ql = q.trim().toLowerCase();
  const shown = rows.filter((r) => (!co || r.key === co) && (!ql || [r.custNo, r.custDesc, r.p.code, r.p.name, r.p.description, r.p.mfr_part_no, r.p.supplier, r.p.dev_no, r.p.prod_no].some((x) => x?.toLowerCase().includes(ql))));
  const groups = new Map<string, Row[]>();
  shown.forEach((r) => groups.set(r.key, [...(groups.get(r.key) ?? []), r]));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Companies", companies.length, "text-slate-900"],
          ["Parts (our part no.)", new Set(rows.map((r) => r.p.id)).size, "text-brand-700"],
          ["Linked to customer part no.", rows.filter((r) => r.custNo).length, "text-sky-700"],
          ["No customer part no. yet", rows.filter((r) => !r.custNo).length, "text-amber-700"],
        ].map(([l, v, c]) => (
          <div key={l as string} className="card p-4">
            <div className="text-xs font-medium text-slate-500">{l}</div>
            <div className={`mt-1 text-2xl font-bold tabular-nums ${c}`}>{v}</div>
          </div>
        ))}
      </div>

      <div className="card space-y-3 p-4">
        <input className="input w-full" placeholder="Search customer part no., our part no., name, description, manufacturer part no., supplier…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex flex-wrap gap-1.5">
          <button className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ${!co ? "bg-brand-700 text-white ring-brand-700" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"}`} onClick={() => setCo("")}>
            All companies · {rows.length}
          </button>
          {companies.map((c) => (
            <button key={c.key} className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ${co === c.key ? "bg-brand-700 text-white ring-brand-700" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"}`} onClick={() => setCo(co === c.key ? "" : c.key)}>
              {c.name} · {c.n}
            </button>
          ))}
        </div>
      </div>

      {[...groups].map(([key, list]) => (
        <div key={key} className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3">
            <h2 className="font-semibold text-slate-900">{list[0].company}</h2>
            <div className="flex gap-1.5 text-xs">
              <span className="chip bg-white text-slate-700 ring-1 ring-slate-200">{list.length} part{list.length > 1 ? "s" : ""}</span>
              {list.some((r) => !r.custNo) && <span className="chip bg-amber-50 text-amber-800">{list.filter((r) => !r.custNo).length} without their part no.</span>}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-5 py-2 font-medium">Their part no.</th>
                  <th className="px-3 py-2 font-medium">Our part no. · name</th>
                  <th className="px-3 py-2 font-medium">Description</th>
                  <th className="px-3 py-2 font-medium">Manufacturer part no.</th>
                  <th className="px-3 py-2 font-medium">Supplier</th>
                  <th className="px-3 py-2 text-right font-medium">BOM</th>
                  <th className="px-3 py-2 font-medium">Added</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {list.map((r) => {
                  const st = fgStage(r.p.code);
                  return (
                    <tr key={r.p.id + (r.custNo ?? "")} className={r.p.active ? "" : "opacity-50"}>
                      <td className="px-5 py-2.5 align-top">
                        {r.custNo ? <span className="whitespace-nowrap rounded-md bg-sky-50 px-1.5 py-0.5 font-mono text-xs font-semibold text-sky-800 ring-1 ring-sky-200">{r.custNo}</span> : <span className="text-xs text-slate-400">—</span>}
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <div className="whitespace-nowrap font-mono text-xs font-semibold text-slate-900">{r.p.code}</div>
                        <div className="text-xs text-slate-600">{r.p.name}</div>
                        <div className="mt-0.5 flex gap-1">
                          {st && <span className={`chip text-[10px] ${st === "Development" ? "bg-amber-50 text-amber-800" : "bg-brand-50 text-brand-700"}`}>{st === "Development" ? "RFG · development" : "FG · mass production"}</span>}
                          {!r.p.active && <span className="chip bg-slate-100 text-[10px] text-slate-500">inactive</span>}
                        </div>
                      </td>
                      <td className="max-w-72 px-3 py-2.5 align-top text-xs text-slate-600">{r.p.description || r.custDesc || <span className="text-slate-300">—</span>}</td>
                      <td className="px-3 py-2.5 align-top font-mono text-xs text-slate-600">
                        {r.p.mfr_part_no || r.p.prod_no || <span className="text-slate-300">—</span>}
                        {r.p.dev_no && <div className="text-[11px] text-slate-400">dev {r.p.dev_no}</div>}
                      </td>
                      <td className="px-3 py-2.5 align-top text-xs text-slate-600">{r.p.supplier || <span className="text-slate-300">—</span>}</td>
                      <td className="px-3 py-2.5 text-right align-top text-xs tabular-nums">{r.p.bom ? `${r.p.bom} parts` : <span className="chip bg-amber-50 text-amber-800">No BOM</span>}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 align-top text-xs text-slate-500">{r.p.added_on ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      {!shown.length && <div className="card p-8 text-center text-sm text-slate-500">No parts match.</div>}
    </div>
  );
}
