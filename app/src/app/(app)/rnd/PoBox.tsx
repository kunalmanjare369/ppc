"use client";
// Customer PO for one customer part: read the PDF (page 1: PO no., part no., basic price), save it with the file,
// update it whenever a new PO comes (proto → development → mass production), and open every old PO PDF.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { readScreenshot } from "../requirements/actions";
import { savePo, deletePo } from "./actions";
import { parsePo, pickLine, STAGE_LABEL, type PoLine, type PoStage } from "@/lib/po";

/** Big screenshots → JPEG, longest side 2000 px: smaller upload, faster read. */
export async function shrink(f: File): Promise<File> {
  if (f.size < 1.2e6) return f;
  const img = await createImageBitmap(f);
  const k = Math.min(1, 2000 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  const b = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.9));
  return b ? new File([b], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : f;
}

const shotName = (type: string) => `PO screenshot ${new Date().toLocaleDateString("en-CA")}.${type.split("/")[1]?.replace("jpeg", "jpg") || "png"}`;

export type Po = { id: string; customer_id: string; customer_part_no: string; po_no: string; po_date: string | null; rate: number | null; currency: string; stage: PoStage; file_name: string | null; created_at: string };

const money = (r: number | null, cur: string) => (r == null ? "—" : `${cur === "INR" ? "₹" : cur + " "}${r.toLocaleString("en-IN", { maximumFractionDigits: 4 })}`);
const dmy = (d: string | null) => (d ? d.slice(0, 10).split("-").reverse().join(".") : "");
const STAGE_CHIP: Record<PoStage, string> = { proto: "bg-violet-50 text-violet-700", dev: "bg-amber-50 text-amber-800", mass: "bg-emerald-50 text-emerald-700" };

type Draft = { file: File; po_no: string; po_date: string; rate: string; currency: string; stage: PoStage; lines: PoLine[]; readNo: string };

export function PoBox({ customerId, custPartNo, pos, hasAi, stage }: { customerId: string; custPartNo: string; pos: Po[]; hasAi: boolean; stage: PoStage }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [d, setD] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [all, setAll] = useState(false);
  const [drag, setDrag] = useState(false);
  const cur = pos[0];
  const prev = pos.find((p) => p.rate != null && p.id !== cur?.id);

  // screenshot from the clipboard (Win+Shift+S, then this button or Ctrl+V in the box)
  const fromClipboard = async () => {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith("image/"));
        if (type) return onFile(new File([await item.getType(type)], shotName(type), { type }));
      }
      setMsg("No screenshot copied. Press Win+Shift+S, select the PO, then Paste screenshot.");
    } catch {
      setMsg("Click in this box and press Ctrl+V to paste the screenshot.");
    }
  };
  const onPaste = (e: React.ClipboardEvent) => {
    const f = [...e.clipboardData.files].find((x) => x.type.startsWith("image/"));
    if (!f || d || busy) return;
    e.preventDefault();
    onFile(new File([f], shotName(f.type), { type: f.type }));
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setMsg("");
    if (!/pdf$|^image\//i.test(f.type || f.name)) return setMsg("The PO must be a PDF or a screenshot.");
    if (f.type.startsWith("image/")) f = await shrink(f);
    if (f.size > 3.8e6) return setMsg("File is over 3.8 MB.");
    const blank: Draft = { file: f, po_no: "", po_date: "", rate: "", currency: "INR", stage, lines: [], readNo: "" };
    if (!hasAi) return setD(blank), setMsg("Reading needs the Gemini key: type the PO no. and price.");
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", f);
      fd.append("mode", "po");
      const r = await readScreenshot(fd);
      const po = r.ok ? parsePo(r.text ?? "") : null;
      if (!po) return setD(blank), setMsg(r.ok ? "Could not read this PO: type the PO no. and price." : r.error ?? "Could not read it.");
      const line = pickLine(po.lines, custPartNo);
      setD({ ...blank, po_no: po.poNo, po_date: po.poDate ?? "", currency: po.currency, lines: po.lines, rate: line?.rate != null ? String(line.rate) : "", readNo: line?.partNo ?? "" });
    } catch (err) {
      setD(blank);
      setMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    d &&
    start(async () => {
      const fd = new FormData();
      fd.append("file", d.file);
      Object.entries({ customer_id: customerId, customer_part_no: custPartNo, po_no: d.po_no, po_date: d.po_date, rate: d.rate, currency: d.currency, stage: d.stage }).forEach(([k, v]) => fd.append(k, v));
      const r = await savePo(fd);
      if (!r.ok) return setMsg("Error: " + r.error);
      setD(null);
      setMsg("");
      router.refresh();
    });

  const remove = (p: Po) => {
    if (!confirm(`Delete PO ${p.po_no} (${dmy(p.po_date) || "no date"}) and its file?`)) return;
    start(async () => {
      await deletePo(p.id);
      router.refresh();
    });
  };

  const k = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const lbl = "space-y-1 text-[11px] font-medium text-slate-600";
  const bad = !!d?.readNo && k(d.readNo) !== k(custPartNo);
  return (
    <div
      className={"space-y-2 rounded-lg text-xs outline-none transition " + (drag ? "bg-brand-50 ring-2 ring-brand-400 ring-offset-2" : "")}
      tabIndex={-1}
      onPaste={onPaste}
      onDragOver={(e) => { if (!d && !busy && [...e.dataTransfer.types].includes("Files")) { e.preventDefault(); e.stopPropagation(); setDrag(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false); }}
      onDrop={(e) => { setDrag(false); const f = e.dataTransfer.files[0]; if (f && !d && !busy) { e.preventDefault(); e.stopPropagation(); onFile(f); } }}
    >
      {drag && <div className="rounded-lg bg-brand-600 px-3 py-2 text-center font-semibold text-white">Drop the PO here (PDF or screenshot)</div>}
      {cur ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={"chip " + STAGE_CHIP[cur.stage]}>{STAGE_LABEL[cur.stage]}</span>
          <span>PO <b className="font-mono">{cur.po_no}</b>{cur.po_date && <span className="text-slate-500"> · {dmy(cur.po_date)}</span>}</span>
          <b className="tabular-nums text-slate-900">{money(cur.rate, cur.currency)}</b>
          {prev && prev.rate !== cur.rate && <span className="text-slate-400">was {money(prev.rate, prev.currency)}</span>}
          <a className="text-brand-700 underline" href={`/rnd/po/${cur.id}`} target="_blank" rel="noreferrer">View PO</a>
          <button type="button" className="text-rose-600 hover:underline disabled:opacity-50" disabled={pending} onClick={() => remove(cur)}>🗑 Delete</button>
        </div>
      ) : (
        <div className="text-slate-400">No customer PO yet</div>
      )}

      {!d && (
        <div className="flex flex-wrap items-center gap-2">
          <label className={"btn cursor-pointer px-2.5 py-1 text-xs " + (busy ? "opacity-60" : "")}>
            {busy ? "Reading PO…" : cur ? "⟳ Update PO (PDF / image)" : "+ Add PO (PDF / image)"}
            <input type="file" className="hidden" accept="application/pdf,.pdf,image/*" disabled={busy} onChange={(ev) => { onFile(ev.target.files?.[0]); ev.target.value = ""; }} />
          </label>
          {!busy && <button type="button" className="btn px-2.5 py-1 text-xs" title="Win+Shift+S to take the screenshot, then click here (or Ctrl+V in this box)" onClick={fromClipboard}>📋 Paste screenshot</button>}
          {!busy && <span className="text-slate-400">or drag and drop the PO here</span>}
          {pos.length > 0 && <button type="button" className="text-slate-500 hover:underline" onClick={() => setAll(!all)}>{all ? "Hide" : "All POs"} ({pos.length})</button>}
        </div>
      )}

      {d && (
        <div className={"space-y-2 rounded-xl border-2 p-3 " + (bad ? "border-rose-500 bg-rose-50" : "border-sky-200 bg-sky-50/50")}>
          <div className="font-semibold text-slate-800">New PO from <span className="font-normal text-slate-500">{d.file.name}</span></div>
          {d.lines.length > 1 && (
            <label className={lbl + " block"}>
              Line for our part {custPartNo}
              <select className="input w-full py-1 text-xs" value={d.readNo} onChange={(e) => { const l = d.lines.find((x) => x.partNo === e.target.value); setD({ ...d, readNo: e.target.value, rate: l?.rate != null ? String(l.rate) : "" }); }}>
                <option value="">— choose the PO line —</option>
                {d.lines.map((l) => <option key={l.partNo + l.rate} value={l.partNo}>{l.partNo} · {l.description} · {l.rate}</option>)}
              </select>
            </label>
          )}
          {d.readNo && (k(d.readNo) === k(custPartNo)
            ? <div className="text-emerald-700">✓ PO part no. {d.readNo} matches</div>
            : <div className="rounded-lg bg-rose-600 px-2 py-1.5 font-semibold text-white">✕ Part no. does not match: PO says <span className="font-mono">{d.readNo}</span>, customer part no. is <span className="font-mono">{custPartNo}</span>. Check it is the same part.</div>)}
          <div className="grid gap-2 sm:grid-cols-4">
            <label className={lbl}>PO no. *<input className="input w-full py-1 font-mono text-xs" value={d.po_no} onChange={(e) => setD({ ...d, po_no: e.target.value })} /></label>
            <label className={lbl}>PO date<input type="date" className="input w-full py-1 text-xs" value={d.po_date} onChange={(e) => setD({ ...d, po_date: e.target.value })} /></label>
            <label className={lbl}>Basic price ({d.currency}) / pc<input className="input w-full py-1 text-right text-xs tabular-nums" inputMode="decimal" value={d.rate} onChange={(e) => setD({ ...d, rate: e.target.value })} /></label>
            <label className={lbl}>Stage
              <select className="input w-full py-1 text-xs" value={d.stage} onChange={(e) => setD({ ...d, stage: e.target.value as PoStage })}>
                {(Object.keys(STAGE_LABEL) as PoStage[]).map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
              </select>
            </label>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn-primary px-3 py-1 text-xs" disabled={pending || !d.po_no.trim()} onClick={save}>{pending ? "Saving…" : cur ? "Save as current PO" : "Save PO"}</button>
            <button type="button" className="btn px-3 py-1 text-xs" onClick={() => { setD(null); setMsg(""); }}>Cancel</button>
          </div>
          {cur && <div className="text-slate-500">The old PO {cur.po_no} stays in All POs with its file.</div>}
        </div>
      )}

      {msg && <div className="text-rose-700">{msg}</div>}

      {all && !d && (
        <table className="w-auto rounded-lg border border-slate-200 bg-white">
          <tbody className="divide-y divide-slate-100">
            {pos.map((p, i) => (
              <tr key={p.id} className={i === 0 ? "bg-sky-50/50" : ""} title={`Added ${new Date(p.created_at).toLocaleDateString("en-GB").replace(/\//g, ".")} · ${p.file_name ?? ""}`}>
                <td className="whitespace-nowrap px-2 py-1"><span className={"chip " + STAGE_CHIP[p.stage]}>{STAGE_LABEL[p.stage]}</span></td>
                <td className="px-2 py-1 font-mono">{p.po_no}{i === 0 && <span className="ml-1 font-sans text-sky-700">current</span>}</td>
                <td className="px-2 py-1 text-slate-500">{dmy(p.po_date)}</td>
                <td className="px-2 py-1 text-right tabular-nums">{money(p.rate, p.currency)}</td>
                <td className="px-2 py-1"><a className="text-brand-700 underline" href={`/rnd/po/${p.id}`} target="_blank" rel="noreferrer">{/\.pdf$/i.test(p.file_name ?? ".pdf") ? "PDF" : "Image"}</a></td>
                <td className="px-2 py-1 text-right"><button type="button" className="text-slate-400 hover:text-rose-600" title="Delete this PO" onClick={() => remove(p)}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
