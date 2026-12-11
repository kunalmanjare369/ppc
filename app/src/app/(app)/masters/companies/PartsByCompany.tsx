"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { editPart, deletePart, moveToFg, moveToRfg, type PartEdit } from "./actions";
import { ChildPartsEditor, blankChild, childLines, type ChildRow, type PartLite } from "@/components/ChildPartsEditor";
import { fgStage } from "@/lib/ebom";

export type Part = {
  id: string; code: string; name: string; customer: string | null; active: boolean; description: string | null;
  mfr_part_no: string | null; supplier: string | null; dev_no: string | null; prod_no: string | null; added_on: string | null; bom: number;
  rfg_code?: string | null; moved_to_fg_on?: string | null; fg_code?: string | null; back_to_rfg_on?: string | null; back_to_rfg_reason?: string | null;
};
export type Link = { customer_id: string; customer_part_no: string; product_id: string; description: string | null };
type Row = { key: string; company: string; custNo: string | null; custDesc: string | null; p: Part };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

type Stage = "rfg" | "fg" | "other";
/** RFG… = development, FG… = mass production (Excel's leading ' ignored) */
const stageOf = (code: string): Stage => (/^'?RFG/i.test(code.trim()) ? "rfg" : /^'?FG/i.test(code.trim()) ? "fg" : "other");

export function PartsByCompany({ customers, links, parts, bomOf, childParts }: { customers: { id: string; name: string }[]; links: Link[]; parts: Part[]; bomOf: Record<string, ChildRow[]>; childParts: PartLite[] }) {
  const [co, setCo] = useState("");
  const [q, setQ] = useState("");
  const [st, setSt] = useState<"" | Stage>("");
  const [ed, setEd] = useState<(Omit<PartEdit, "children"> & { rowKey: string }) | null>(null);
  const [kids, setKids] = useState<ChildRow[]>([]);
  const [msg, setMsg] = useState("");
  const [back, setBack] = useState<{ from: string; code: string; reason: string; show: boolean } | null>(null);
  const goBack = () =>
    ed && back &&
    start(async () => {
      const res = await moveToRfg(ed.id, back.code, back.reason);
      if (!res.ok) return setMsg("Error: " + res.error);
      setEd(null);
      setBack(null);
      setMsg(`${back.from} moved back to development as ${res.code}.`);
      router.refresh();
    });
  const [mv, setMv] = useState<{ id: string; from: string; name: string; bom: number; code: string } | null>(null);
  const move = () =>
    mv &&
    start(async () => {
      const res = await moveToFg(mv.id, mv.code);
      if (!res.ok) return setMsg("Error: " + res.error);
      setMv(null);
      setMsg(`${mv.from} moved to mass production as ${res.code}.`);
      router.refresh();
    });
  const [pending, start] = useTransition();
  const router = useRouter();
  const open = (r: Row) => {
    const c = r.p.code.trim().replace(/^'+/, "").toUpperCase();
    setBack(stageOf(c) === "fg" ? { from: c, code: r.p.rfg_code || c.replace(/^FG/, "RFG"), reason: "", show: false } : null);
    setKids(bomOf[r.p.id]?.length ? bomOf[r.p.id].map((k) => ({ ...k })) : [blankChild()]);
    setEd({
      rowKey: r.p.id + (r.custNo ?? ""), id: r.p.id, code: r.p.code, name: r.p.name, description: r.p.description ?? "", mfr_part_no: r.p.mfr_part_no ?? "",
      supplier: r.p.supplier ?? "", dev_no: r.p.dev_no ?? "", prod_no: r.p.prod_no ?? "", added_on: r.p.added_on ?? "",
      link: r.key.startsWith("t:") ? null : { customer_id: r.key, old: r.custNo, part_no: r.custNo ?? "", description: r.custDesc ?? "" },
    });
  };
  const remove = (r: Row) => {
    const others = rows.filter((x) => x.p.id === r.p.id && x.custNo).map((x) => `${x.company} ${x.custNo}`);
    if (!confirm(`Delete ${r.p.code} (${r.p.name})?\n\nIts BOM (${r.p.bom} parts) and its rows in plans are deleted too.${others.length ? `\nLinks to ${others.join(", ")} are removed (they will show as new parts if still ordered).` : ""}\nIf it has daily production, it is only made inactive.\n\nThis cannot be undone.`)) return;
    start(async () => {
      const res = await deletePart(r.p.id);
      if (!res.ok) return setMsg("Error: " + res.error);
      setMsg(res.inactive ? `${r.p.code} has daily production, so it was made inactive instead of deleted.` : `Deleted ${r.p.code}.`);
      if (ed?.id === r.p.id) setEd(null);
      router.refresh();
    });
  };
  const save = () =>
    ed &&
    start(async () => {
      const r = await editPart({ ...ed, children: childLines(kids) });
      if (!r.ok) return setMsg("Error: " + r.error);
      setMsg(`Saved ${ed.code.trim().toUpperCase()}.`);
      setEd(null);
      router.refresh();
    });
  const F = ({ k, label, mono, type, wide }: { k: "code" | "name" | "description" | "mfr_part_no" | "supplier" | "dev_no" | "prod_no" | "added_on"; label: string; mono?: boolean; type?: string; wide?: boolean }) => (
    <label className={`space-y-0.5 text-[11px] font-medium text-slate-600 ${wide ? "sm:col-span-2" : ""}`}>
      {label}
      <input type={type ?? "text"} className={`input w-full py-1.5 text-xs ${mono ? "font-mono" : ""}`} value={ed![k]} onChange={(e) => setEd({ ...ed!, [k]: e.target.value })} />
    </label>
  );

  // a part belongs to the company it is linked to (their part no. = ours); unlinked parts go by the customer on the product
  const rows = (() => {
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
  })();

  const companies = (() => {
    const m = new Map<string, { key: string; name: string; n: number }>();
    rows.forEach((r) => {
      const c = m.get(r.key) ?? { key: r.key, name: r.company, n: 0 };
      c.n++;
      m.set(r.key, c);
    });
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  })();

  const ql = q.trim().toLowerCase();
  const inCo = rows.filter((r) => !co || r.key === co);
  const shown = inCo.filter((r) => (!st || stageOf(r.p.code) === st) && (!ql || [r.custNo, r.custDesc, r.p.code, r.p.name, r.p.description, r.p.mfr_part_no, r.p.supplier, r.p.dev_no, r.p.prod_no].some((x) => x?.toLowerCase().includes(ql))));
  const groups = new Map<string, Row[]>();
  shown.forEach((r) => groups.set(r.key, [...(groups.get(r.key) ?? []), r]));

  const editForm = (r: Row) => ed && (
    <div className="border-b border-brand-200 bg-brand-50/50 px-5 py-4">
      <div className="mb-2 text-sm font-semibold text-slate-900">Edit {r.p.code} <span className="font-normal text-slate-500">· {r.company}</span></div>
                          <div className="grid gap-2 sm:grid-cols-2">
                            {ed.link && (
                              <>
                                <label className="space-y-0.5 text-[11px] font-medium text-slate-600">
                                  Their part no. ({r.company})
                                  <input className="input w-full py-1.5 font-mono text-xs" placeholder="none" value={ed.link.part_no} onChange={(e) => setEd({ ...ed, link: { ...ed.link!, part_no: e.target.value } })} />
                                </label>
                                <label className="space-y-0.5 text-[11px] font-medium text-slate-600">
                                  Their description
                                  <input className="input w-full py-1.5 text-xs" value={ed.link.description} onChange={(e) => setEd({ ...ed, link: { ...ed.link!, description: e.target.value } })} />
                                </label>
                              </>
                            )}
                            {F({ k: "code", label: "Our part no. *", mono: true })}
                            {F({ k: "name", label: "Part name *" })}
                            {F({ k: "description", label: "Description", wide: true })}
                            {F({ k: "mfr_part_no", label: "Manufacturer part no.", mono: true })}
                            {F({ k: "supplier", label: "Supplier name" })}
                            {F({ k: "dev_no", label: "Development no.", mono: true })}
                            {F({ k: "prod_no", label: "Production no.", mono: true })}
                            {F({ k: "added_on", label: "Date", type: "date" })}
                          </div>
                          <div className="mt-3"><ChildPartsEditor kids={kids} setKids={setKids} parts={childParts} /></div>
                          {ed.link?.old && !ed.link.part_no.trim() && <p className="mt-2 text-xs text-amber-700">Their part no. is empty: the link to {ed.link.old} will be removed.</p>}
                          <div className="mt-3 flex gap-2">
                            <button className="btn-primary" disabled={pending || !ed.code.trim() || !ed.name.trim()} onClick={save}>{pending ? "Saving…" : "Save"}</button>
                            <button className="btn" onClick={() => setEd(null)}>Cancel</button>
</div>
                          {back && (
                            <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50/60 p-3">
                              {!back.show ? (
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-xs text-amber-900">This part is in mass production (FG). Problem found? You can shift it back to development.</span>
                                  <button className="rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700" onClick={() => setBack({ ...back, show: true })}>← Move back to RFG</button>
                                </div>
                              ) : (
                                <div className="space-y-2">
                                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                                    Move back to RFG (development)
                                    <span className="chip bg-emerald-50 font-mono text-emerald-800">{back.from}</span><span className="text-slate-400">→</span>
                                    <span className="chip bg-amber-100 font-mono text-amber-900">{back.code.trim().toUpperCase() || "RFG…"}</span>
                                  </div>
                                  <div className="grid gap-2 sm:grid-cols-2">
                                    <label className="space-y-1 text-xs font-medium text-slate-600">
                                      RFG code (SAP code)
                                      <input className="input w-full py-1.5 font-mono text-xs" value={back.code} onChange={(e) => setBack({ ...back, code: e.target.value })} />
                                    </label>
                                    <label className="space-y-1 text-xs font-medium text-slate-600 sm:col-span-2">
                                      Reason for shifting from FG to RFG *
                                      <textarea autoFocus rows={2} className="input w-full text-sm" placeholder="e.g. Customer changed the design, new trial lot needed" value={back.reason} onChange={(e) => setBack({ ...back, reason: e.target.value })} />
                                    </label>
                                  </div>
                                  {!/^RFG/i.test(back.code.trim()) && <p className="text-xs text-rose-700">The RFG code must start with RFG.</p>}
                                  <p className="text-xs text-slate-500">Same part: BOM, customer part no., POs, plans and history stay. {back.from} and your reason are kept on the part.</p>
                                  <div className="flex gap-2">
                                    <button className="rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-40" disabled={pending || !/^RFG/i.test(back.code.trim()) || back.reason.trim().length < 3} onClick={goBack}>{pending ? "Moving…" : "Yes, move back to RFG"}</button>
                                    <button className="btn" onClick={() => setBack({ ...back, show: false, reason: "" })}>Cancel</button>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
    </div>
  );

  return (
    <div className="space-y-4">
      <datalist id="part-list">
        {childParts.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
      </datalist>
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
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-medium text-slate-500">Stage</span>
          {([["", "All", "bg-brand-700 ring-brand-700"], ["rfg", "RFG · development", "bg-amber-600 ring-amber-600"], ["fg", "FG · mass production", "bg-emerald-700 ring-emerald-700"], ["other", "Other codes", "bg-slate-700 ring-slate-700"]] as const)
            .filter(([k]) => !k || k !== "other" || inCo.some((r) => stageOf(r.p.code) === "other"))
            .map(([k, label, on]) => (
              <button key={k} className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ${st === k ? on + " text-white" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"}`} onClick={() => setSt(k)}>
                {label} · {k ? inCo.filter((r) => stageOf(r.p.code) === k).length : inCo.length}
              </button>
            ))}
        </div>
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
          {(() => { const r = list.find((x) => ed?.rowKey === x.p.id + (x.custNo ?? "")); return r && editForm(r); })()}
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
                  <th className="px-3 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {list.map((r) => {
                  const st = fgStage(r.p.code);
                  const rk = r.p.id + (r.custNo ?? "");
                  return (
                    <tr key={rk} className={ed?.rowKey === rk ? "bg-brand-50 ring-2 ring-inset ring-brand-300" : r.p.active ? "" : "opacity-50"}>
                      <td className="px-5 py-2.5 align-top">
                        {r.custNo ? <span className="whitespace-nowrap rounded-md bg-sky-50 px-1.5 py-0.5 font-mono text-xs font-semibold text-sky-800 ring-1 ring-sky-200">{r.custNo}</span> : <span className="text-xs text-slate-400">—</span>}
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <div className="whitespace-nowrap font-mono text-xs font-semibold text-slate-900">{r.p.code}</div>
                        {r.p.back_to_rfg_on && stageOf(r.p.code) === "rfg" && (
                          <div className="max-w-56 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-900">↩ back from <span className="font-mono">{r.p.fg_code}</span> · {r.p.back_to_rfg_on.split("-").reverse().join(".")}: <i>{r.p.back_to_rfg_reason}</i></div>
                        )}
                        {r.p.rfg_code && stageOf(r.p.code) === "fg" && <div className="whitespace-nowrap text-[10px] text-slate-400">was <span className="font-mono">{r.p.rfg_code}</span>{r.p.moved_to_fg_on && ` · moved ${r.p.moved_to_fg_on.split("-").reverse().join(".")}`}</div>}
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
                      <td className="px-3 py-2.5 align-top">
                        <div className="flex gap-1.5">
                          {stageOf(r.p.code) === "rfg" && (
                            <button className="whitespace-nowrap rounded-xl bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700" disabled={pending} title="RFG material is okay: shift it to FG (mass production)"
                              onClick={() => setMv({ id: r.p.id, from: r.p.code, name: r.p.name, bom: r.p.bom, code: r.p.code.trim().replace(/^'+/, "").toUpperCase().replace(/^RFG/, "FG") })}>→ Move to FG</button>
                          )}
                          <button className="btn px-2.5 py-1 text-xs" onClick={() => open(r)}>Edit</button>
                          <button className="btn border-rose-200 px-2.5 py-1 text-xs text-rose-700 hover:bg-rose-50" disabled={pending} onClick={() => remove(r)}>Delete</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      {!shown.length && <div className="card p-8 text-center text-sm text-slate-500">No parts match.</div>}
      {mv && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && setMv(null)}>
          <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-2xl">
            <div className="text-base font-semibold text-slate-900">Move to FG (mass production)?</div>
            <div className="flex items-center gap-2 text-sm">
              <span className="chip bg-amber-50 font-mono text-amber-800">{mv.from}</span>
              <span className="text-slate-400">→</span>
              <span className="chip bg-emerald-50 font-mono text-emerald-800">{mv.code.trim().toUpperCase() || "FG…"}</span>
            </div>
            <div className="text-xs text-slate-600">{mv.name}</div>
            <label className="block space-y-1 text-xs font-medium text-slate-600">
              New FG code (SAP code)
              <input autoFocus className="input w-full font-mono" value={mv.code} onChange={(e) => setMv({ ...mv, code: e.target.value })} onKeyDown={(e) => e.key === "Enter" && move()} />
            </label>
            <p className="text-xs text-slate-500">Same part, new code: its BOM ({mv.bom} parts), customer part no., POs, plans and history stay with it. The RFG code is kept as &ldquo;was {mv.from}&rdquo;.</p>
            {!/^FG/i.test(mv.code.trim()) && <p className="text-xs text-rose-700">The FG code must start with FG.</p>}
            <div className="flex justify-end gap-2">
              <button className="btn" onClick={() => setMv(null)}>Cancel</button>
              <button className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-40" disabled={pending || !/^FG/i.test(mv.code.trim())} onClick={move}>{pending ? "Moving…" : "Yes, move to FG"}</button>
            </div>
          </div>
        </div>
      )}
      {msg && <button className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl bg-slate-900 px-4 py-2.5 text-left text-sm text-white shadow-lg" onClick={() => setMsg("")}>{msg}</button>}
    </div>
  );
}
