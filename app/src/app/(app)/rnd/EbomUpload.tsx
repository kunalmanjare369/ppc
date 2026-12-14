"use client";
// R&D's EBOM for one customer part (or any part when target is null): Excel / PDF → our FG, its BOM and the link.
// Used under each customer part no. on R&D and on Regular parts. The preview opens under the button.
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { readScreenshot } from "../requirements/actions";
import { saveEbom } from "./actions";
import { parseEbom, bomLines, fgStage, type Ebom } from "@/lib/ebom";
import { partKey } from "@/lib/demand";
import type { DemandData } from "@/lib/data";
import type { PartLite } from "@/components/ChildPartsEditor";
import { ChildPartsEditor, blankChild, childLines, type ChildRow } from "@/components/ChildPartsEditor";
import { PoBox, type Po } from "./PoBox";

export type Fg = { id: string; code: string; name: string; customer: string | null; customer_part_no: string | null; dev_no: string | null; prod_no: string | null; ebom_ref: string | null; bom: number; model?: string | null };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export function Stage({ code }: { code: string }) {
  const s = fgStage(code);
  return s ? <span className={`chip ${s === "Development" ? "bg-amber-50 text-amber-800" : "bg-brand-50 text-brand-700"}`}>{s === "Development" ? "RFG · development" : "FG · mass production"}</span> : null;
}

export function EbomUpload({ data, fgs, parts, hasAi, pos, target, label, hint }: {
  data: DemandData; fgs: Fg[]; parts: PartLite[]; hasAi: boolean; pos: Po[];
  /** the customer part the EBOM is for: its customer and part no. are filled in */
  target: { customer_id: string; no: string } | null;
  label: string; hint?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const custName = new Map(data.customers.map((c) => [c.id, c.name]));
  const fgById = new Map(fgs.map((f) => [f.id, f]));
  const haveCode = new Set(parts.map((p) => p.code.toUpperCase()));
  const posOf = (customer_id: string, no: string) => pos.filter((p) => p.customer_id === customer_id && partKey(p.customer_part_no) === partKey(no));
  const poStage = (code: string) => (/^'?RFG/i.test(code.trim()) ? "dev" : "mass") as Po["stage"];
  const [busy, setBusy] = useState("");
  const [drag, setDrag] = useState(false);
  const [e, setE] = useState<(Ebom & { file: string }) | null>(null);
  // child parts deleted from the uploaded EBOM: code → reason (saved as a record with the EBOM)
  const [gone, setGone] = useState<Record<string, string>>({});
  const [del, setDel] = useState<{ code: string; name: string; qty: number; unit: string } | null>(null);
  const [reason, setReason] = useState("");
  // child parts added by hand to the uploaded EBOM (missing or wrong in R&D's file)
  const [extra, setExtra] = useState<ChildRow[]>([]);
  const [form, setForm] = useState({ code: "", name: "", customer_id: "", customerPartNo: "" });
  const bom = e && bomLines(e);
  const keep = bom ? bom.lines.filter((l) => !(l.code in gone)) : [];
  const inEbom = new Set(keep.map((l) => l.code.toUpperCase()));
  const manual = childLines(extra).map((k) => ({ ...k, code: k.code.toUpperCase() }));
  const twice = manual.filter((k, i) => inEbom.has(k.code) || manual.findIndex((m) => m.code === k.code) < i);
  const noQty = manual.filter((k) => !(k.qty > 0));
  const added = manual.filter((k) => k.qty > 0 && !twice.includes(k));
  const total = keep.length + added.length;
  const link = e && data.links.find((l) => partKey(l.customer_part_no) === partKey(form.customerPartNo) && (!form.customer_id || l.customer_id === form.customer_id));
  const linkedFg = link?.product_id ? fgById.get(link.product_id) : undefined;
  const sameCode = fgs.find((f) => f.code.toUpperCase() === form.code.trim().toUpperCase());

  const take = (x: Ebom | null, file: string) => {
    if (!x) return setMsg(`No BOM table found in ${file} (needs S. No. and SAP CODE columns).`);
    const byPart = data.links.find((l) => partKey(l.customer_part_no) === partKey(x.customerPartNo));
    const byName = data.customers.find((c) => norm(c.name) === norm(x.customer)) ?? data.customers.find((c) => norm(x.customer) && (norm(c.name).includes(norm(x.customer)) || norm(x.customer).includes(norm(c.name))));
    setE({ ...x, file });
    setGone({});
    setExtra([]);
    const row = target;
    setForm({ code: x.fgCode, name: x.product, customer_id: row?.customer_id ?? byPart?.customer_id ?? byName?.id ?? "", customerPartNo: row?.no ?? x.customerPartNo });
    setMsg("");
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setE(null);
    setMsg("");
    try {
      if (/\.(xlsx|xlsm)$/i.test(f.name)) {
        setBusy("Reading Excel…");
        const [{ default: ExcelJS }, { sheetToRows }] = await Promise.all([import("exceljs"), import("@/lib/excel-import")]);
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(await f.arrayBuffer());
        take(wb.worksheets.map((ws) => parseEbom(sheetToRows(ws))).find(Boolean) ?? null, f.name);
      } else if (/^image\/|application\/pdf/.test(f.type)) {
        if (!hasAi) return setMsg("Reading PDFs needs the Gemini key on the server. Ask R&D for the Excel.");
        if (f.size > 3.8e6) return setMsg("File is over 3.8 MB.");
        setBusy("Reading the PDF with AI… (10-30 s)");
        const fd = new FormData();
        fd.append("file", f);
        fd.append("mode", "ebom");
        const r = await readScreenshot(fd);
        if (!r.ok) return setMsg(r.error ?? "Could not read it.");
        take(parseEbom((r.text ?? "").split(/\r?\n/).map((l) => l.split("\t"))), f.name);
      } else setMsg("Upload the EBOM as Excel (.xlsx) or PDF.");
    } catch (err) {
      setMsg(String(err));
    } finally {
      setBusy("");
    }
  };

  const save = () =>
    e && bom &&
    start(async () => {
      const cust = data.customers.find((c) => c.id === form.customer_id);
      const r = await saveEbom({
        fg: {
          code: form.code.trim().toUpperCase(), name: form.name.trim(), customer: linkedFg?.customer ?? cust?.name ?? (e.customer || null),
          customer_part_no: form.customerPartNo.trim() || null, dev_no: e.devNo || null, prod_no: e.prodNo || null, ...(e.model.trim() && { model: e.model.trim() }), // an EBOM without a model keeps the one typed
          ebom_ref: [e.doc, e.rev && "Rev " + e.rev, e.date].filter(Boolean).join(" · ") || e.file,
        },
        linked_product_id: linkedFg?.id ?? null,
        lines: [...keep, ...added],
        removed: bom.lines.filter((l) => l.code in gone).map((l) => ({ code: l.code, name: l.name, qty: l.qty, reason: gone[l.code] })),
        link: form.customer_id && form.customerPartNo.trim() ? { customer_id: form.customer_id, customer_part_no: link?.customer_part_no ?? form.customerPartNo.trim(), description: link?.description ?? form.name.trim() } : null,
      });
      if (!r.ok) return setMsg("Error: " + r.error);
      setMsg(`Saved ${form.code}: ${r.bomLines} child parts in the BOM${Object.keys(gone).length ? `, ${Object.keys(gone).length} deleted with reason` : ""}${r.newParts ? `, ${r.newParts} new in Child parts` : ""}${form.customer_id ? `, linked to ${form.customerPartNo}` : ""}.`);
      setE(null);
      router.refresh();
    });

  return (
    <div className="space-y-3">
      <div
        className={"flex flex-wrap items-center gap-2 rounded-lg border-2 border-dashed px-2 py-1.5 transition " + (drag ? "border-brand-500 bg-brand-50" : "border-transparent")}
        onDragOver={(ev) => { if (!busy && [...ev.dataTransfer.types].includes("Files")) { ev.preventDefault(); ev.stopPropagation(); setDrag(true); } }}
        onDragLeave={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget as Node)) setDrag(false); }}
        onDrop={(ev) => { setDrag(false); const f = ev.dataTransfer.files[0]; if (f && !busy) { ev.preventDefault(); ev.stopPropagation(); onFile(f); } }}
      >
        <button type="button" className="btn-primary whitespace-nowrap px-3 py-1.5 text-xs" disabled={!!busy} onClick={() => fileRef.current?.click()}>{busy || label}</button>
        {drag ? <span className="text-xs font-semibold text-brand-700">Drop the EBOM here (Excel or PDF)</span> : hint && <span className="text-[11px] text-slate-400">{hint}</span>}
        {!drag && !busy && <span className="text-[11px] text-slate-400">· or drag and drop the file here</span>}
        <input ref={fileRef} type="file" className="hidden" accept=".xlsx,.xlsm,.pdf,image/*" onChange={(ev) => { onFile(ev.target.files?.[0]); ev.target.value = ""; }} />
      </div>
      {msg && <div className="rounded-lg bg-slate-900 px-3 py-2 text-xs text-white" onClick={() => setMsg("")}>{msg}</div>}
      {e && bom && (
          <div className="space-y-4 rounded-2xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="chip bg-slate-100 text-slate-700">{e.file}</span>
              {[e.doc, e.rev && "Rev " + e.rev, e.date, e.model && "Model " + e.model].filter(Boolean).join(" · ")}
            </div>
            {form.customer_id && form.customerPartNo.trim() && (
              <div className="rounded-xl border border-slate-200 p-3">
                <div className="mb-2 text-xs font-semibold text-slate-800">Customer PO (PDF) <span className="font-normal text-slate-500">· PO no., part no. and basic price are read from page 1</span></div>
                <PoBox customerId={form.customer_id} custPartNo={form.customerPartNo.trim()} pos={posOf(form.customer_id, form.customerPartNo)} hasAi={hasAi} stage={poStage(form.code)} />
              </div>
            )}
            {target && e.customerPartNo && partKey(e.customerPartNo) !== partKey(target.no) && (
              <div className="rounded-xl border-2 border-rose-500 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-800">✕ This EBOM says customer part no. <span className="font-mono">{e.customerPartNo}</span>, but you uploaded it for <span className="font-mono">{target.no}</span>. Check it is the right file.</div>
            )}
            <div className="grid gap-3 md:grid-cols-2">
              <label className="space-y-1 text-xs font-medium text-slate-600">
                Customer {e.customer && <span className="text-slate-400">(EBOM says {e.customer})</span>}
                <select className="input w-full" value={form.customer_id} onChange={(x) => setForm({ ...form, customer_id: x.target.value })}>
                  <option value="">— not linked to a customer —</option>
                  {data.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium text-slate-600">
                Customer part no.
                <input className="input w-full font-mono" value={form.customerPartNo} onChange={(x) => setForm({ ...form, customerPartNo: x.target.value })} />
              </label>
              <label className="space-y-1 text-xs font-medium text-slate-600">
                Our FG code (SAP code)
                <input className="input w-full font-mono" value={form.code} onChange={(x) => setForm({ ...form, code: x.target.value })} />
                <div><Stage code={form.code} /></div>
              </label>
              <label className="space-y-1 text-xs font-medium text-slate-600">
                FG name
                <input className="input w-full" value={form.name} onChange={(x) => setForm({ ...form, name: x.target.value })} />
              </label>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-600">
              {e.devNo && <span>Development no. <b className="font-mono">{e.devNo}</b></span>}
              {e.prodNo && <span>Production no. <b className="font-mono">{e.prodNo}</b></span>}
            </div>

            <div className="space-y-1 text-sm">
              {link?.rnd_sent_on && !link.product_id && <p className="rounded-xl bg-sky-50 px-3 py-2 text-sky-800">✓ This is the part you sent to R&amp;D on {link.rnd_sent_on} ({custName.get(link.customer_id)} {link.customer_part_no}). It will be linked and leave the waiting list.</p>}
              {linkedFg && linkedFg.code.toUpperCase() !== form.code.trim().toUpperCase() && !sameCode && (
                <p className="rounded-xl bg-amber-50 px-3 py-2 text-amber-900">Our part <b className="font-mono">{linkedFg.code}</b> gets its new code <b className="font-mono">{form.code}</b>{fgStage(linkedFg.code) === "Development" && fgStage(form.code) === "Mass production" ? " (development → mass production)" : ""}. Its plans and history stay with it.</p>
              )}
              {sameCode && <p className="rounded-xl bg-slate-50 px-3 py-2 text-slate-700">FG <b className="font-mono">{sameCode.code}</b> already exists: its BOM ({sameCode.bom} parts) will be replaced by this EBOM.</p>}
              {!form.customer_id && <p className="rounded-xl bg-rose-50 px-3 py-2 text-rose-800">Choose the customer so their part no. {form.customerPartNo} is linked to this FG.</p>}
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs text-slate-500">
                  <tr><th className="px-3 py-2">S. No.</th><th className="px-3 py-2">SAP code</th><th className="px-3 py-2">Child part</th><th className="px-3 py-2">Make</th><th className="px-3 py-2 text-right">Qty / FG</th><th className="px-3 py-2"></th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bom.lines.map((l) => {
                    const g = l.code in gone;
                    const x = g ? "line-through" : "";
                    return (
                    <tr key={l.code} className={g ? "bg-rose-50/60 text-slate-400" : ""}>
                      <td className={"px-3 py-2 text-xs text-slate-400 " + x}>{l.sno}</td>
                      <td className="px-3 py-2 font-mono text-xs"><span className={x}>{l.code}</span>{l.alt.length > 0 && <div className="text-[11px] text-slate-400">also {l.alt.join(", ")}</div>}</td>
                      <td className="px-3 py-2">
                        <span className={x}>{l.name}</span>
                        {g && (
                          <div className="mt-0.5 text-xs text-rose-700">
                            <b>Deleted:</b> {gone[l.code]}
                            <button type="button" className="ml-2 font-medium text-brand-700 underline" onClick={() => setGone((m) => Object.fromEntries(Object.entries(m).filter(([c]) => c !== l.code)))}>Undo</button>
                          </div>
                        )}
                      </td>
                      <td className={"px-3 py-2 text-xs text-slate-500 " + x}>{l.make}</td>
                      <td className={"px-3 py-2 text-right tabular-nums " + x}>{l.qty} <span className="text-xs text-slate-400">{l.unit}</span></td>
                      <td className="px-3 py-2">
                        <div className="flex flex-col items-start gap-1">
                          {g ? <span className="chip bg-rose-100 text-rose-700">deleted</span> : haveCode.has(l.code) ? <span className="chip bg-slate-100 text-slate-600">in system</span> : <span className="chip bg-violet-50 text-violet-700">new part</span>}
                          {!g && <button type="button" className="whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-medium text-rose-600 ring-1 ring-rose-200 hover:bg-rose-50" onClick={() => { setDel(l); setReason(""); }}>🗑 Delete</button>}
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="space-y-2">
              {extra.length ? (
                <>
                  <ChildPartsEditor kids={extra} setKids={setExtra} parts={parts} title="Child parts added by hand" />
                  {twice.length > 0 && <p className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs text-rose-800">Not added, already in the list: {twice.map((k) => k.code).join(", ")}. To change its qty, delete that EBOM row (with reason) and add it here.</p>}
                  {noQty.length > 0 && <p className="text-xs text-amber-800">Give a qty per FG for: {noQty.map((k) => k.code).join(", ")}</p>}
                  {added.length > 0 && <p className="text-xs text-brand-700">✓ {added.length} child part{added.length > 1 ? "s" : ""} added by hand will go into the BOM with the EBOM rows.</p>}
                </>
              ) : (
                <button type="button" className="btn border-dashed border-violet-300 px-3 py-1.5 text-xs text-violet-800" onClick={() => setExtra([blankChild()])}>+ Add child part manually</button>
              )}
            </div>
            {bom.skipped.length > 0 && (
              <p className="text-xs text-amber-800">Not added (no SAP code): {bom.skipped.map((s) => `${s.sno} ${s.desc}`).join("; ")}. Add them in <Link className="underline" href="/masters/parts">Child parts</Link> if you plan them.</p>
            )}
            {del && (
              <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" onMouseDown={(x) => x.target === x.currentTarget && setDel(null)}>
                <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-2xl">
                  <div className="text-base font-semibold text-slate-900">Delete this child part?</div>
                  <div className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-900">
                    <b className="font-mono">{del.code}</b> · {del.name} · {del.qty} {del.unit} per FG
                  </div>
                  <label className="block space-y-1 text-xs font-medium text-slate-600">
                    Reason for deleting *
                    <textarea autoFocus rows={3} className="input w-full text-sm" placeholder="e.g. Not used in this variant, R&D confirmed by mail" value={reason} onChange={(x) => setReason(x.target.value)} />
                  </label>
                  <p className="text-xs text-slate-500">It will not go into the BOM. The reason is kept on record with this EBOM. You can undo until you save.</p>
                  <div className="flex justify-end gap-2">
                    <button type="button" className="btn" onClick={() => setDel(null)}>Cancel</button>
                    <button type="button" className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-40" disabled={reason.trim().length < 3}
                      onClick={() => { setGone({ ...gone, [del.code]: reason.trim() }); setDel(null); }}>Yes, delete</button>
                  </div>
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" disabled={pending || !form.code.trim() || !form.name.trim() || !total} onClick={save}>
                {pending ? "Saving…" : `Create FG, BOM (${total} parts${added.length ? `, ${added.length} added by hand` : ""}) and link`}
              </button>
              <button className="btn" onClick={() => setE(null)}>Cancel</button>
            </div>
          </div>
      )}
    </div>
  );
}
