"use client";
import { Fragment, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { saveRows } from "@/app/actions";
import { readScreenshot } from "../requirements/actions";
import { saveEbom } from "./actions";
import { parseEbom, bomLines, fgStage, type Ebom } from "@/lib/ebom";
import { partKey } from "@/lib/demand";
import type { DemandData } from "@/lib/data";

export type Fg = { id: string; code: string; name: string; customer: string | null; customer_part_no: string | null; dev_no: string | null; prod_no: string | null; ebom_ref: string | null; bom: number };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const days = (d: string) => Math.round((Date.now() - new Date(d).getTime()) / 864e5);

function Stage({ code }: { code: string }) {
  const s = fgStage(code);
  return s ? <span className={`chip ${s === "Development" ? "bg-amber-50 text-amber-800" : "bg-brand-50 text-brand-700"}`}>{s === "Development" ? "RFG · development" : "FG · mass production"}</span> : null;
}

export function RndView({ data, fgs, partCodes, hasAi }: { data: DemandData; fgs: Fg[]; partCodes: string[]; hasAi: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [e, setE] = useState<(Ebom & { file: string }) | null>(null);
  const [form, setForm] = useState({ code: "", name: "", customer_id: "", customerPartNo: "" });
  const [cf, setCf] = useState(""); // customer filter

  const custName = new Map(data.customers.map((c) => [c.id, c.name]));
  const fgById = new Map(fgs.map((f) => [f.id, f]));
  const haveCode = useMemo(() => new Set(partCodes.map((c) => c.toUpperCase())), [partCodes]);
  const linksOf = (id: string) => data.links.filter((l) => l.product_id === id);
  const byCust = (a: string, b: string) => (custName.get(a) ?? "~").localeCompare(custName.get(b) ?? "~");
  const allWaiting = data.links.filter((l) => l.rnd_sent_on && !l.product_id);
  const allDone = fgs.filter((f) => f.ebom_ref);
  const doneCust = (f: Fg) => linksOf(f.id)[0]?.customer_id ?? data.customers.find((c) => norm(c.name) === norm(f.customer ?? ""))?.id ?? "";
  // customer-wise: grouped by customer, oldest sent first inside each
  const waiting = allWaiting.filter((l) => !cf || l.customer_id === cf).sort((a, b) => byCust(a.customer_id, b.customer_id) || a.rnd_sent_on!.localeCompare(b.rnd_sent_on!));
  const done = allDone.filter((f) => !cf || doneCust(f) === cf).sort((a, b) => byCust(doneCust(a), doneCust(b)) || a.code.localeCompare(b.code));
  const count = (id: string) => allWaiting.filter((l) => l.customer_id === id).length + allDone.filter((f) => doneCust(f) === id).length;

  const bom = e && bomLines(e);
  const link = e && data.links.find((l) => partKey(l.customer_part_no) === partKey(form.customerPartNo) && (!form.customer_id || l.customer_id === form.customer_id));
  const linkedFg = link?.product_id ? fgById.get(link.product_id) : undefined;
  const sameCode = fgs.find((f) => f.code.toUpperCase() === form.code.trim().toUpperCase());

  const take = (x: Ebom | null, file: string) => {
    if (!x) return setMsg(`No BOM table found in ${file} (needs S. No. and SAP CODE columns).`);
    const byPart = data.links.find((l) => partKey(l.customer_part_no) === partKey(x.customerPartNo));
    const byName = data.customers.find((c) => norm(c.name) === norm(x.customer)) ?? data.customers.find((c) => norm(x.customer) && (norm(c.name).includes(norm(x.customer)) || norm(x.customer).includes(norm(c.name))));
    setE({ ...x, file });
    setForm({ code: x.fgCode, name: x.product, customer_id: byPart?.customer_id ?? byName?.id ?? "", customerPartNo: x.customerPartNo });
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
          customer_part_no: form.customerPartNo.trim() || null, dev_no: e.devNo || null, prod_no: e.prodNo || null,
          ebom_ref: [e.doc, e.rev && "Rev " + e.rev, e.date].filter(Boolean).join(" · ") || e.file,
        },
        linked_product_id: linkedFg?.id ?? null,
        lines: bom.lines,
        link: form.customer_id && form.customerPartNo.trim() ? { customer_id: form.customer_id, customer_part_no: link?.customer_part_no ?? form.customerPartNo.trim(), description: link?.description ?? form.name.trim() } : null,
      });
      if (!r.ok) return setMsg("Error: " + r.error);
      setMsg(`Saved ${form.code}: ${r.bomLines} child parts in the BOM${r.newParts ? `, ${r.newParts} new in Child parts` : ""}${form.customer_id ? `, linked to ${form.customerPartNo}` : ""}.`);
      setE(null);
      router.refresh();
    });

  const unsend = (customer_id: string, customer_part_no: string) =>
    start(async () => {
      const r = await saveRows("customer_parts", [{ customer_id, customer_part_no, rnd_sent_on: null }]);
      if (r.ok) router.refresh();
      else setMsg("Error: " + r.error);
    });

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <label className="space-y-1 text-xs font-medium text-slate-600">
          Customer
          <select className="input block min-w-64" value={cf} onChange={(x) => setCf(x.target.value)}>
            <option value="">All customers ({allWaiting.length + allDone.length})</option>
            {data.customers.filter((c) => count(c.id)).map((c) => <option key={c.id} value={c.id}>{c.name} ({count(c.id)})</option>)}
          </select>
        </label>
        {cf && <button className="btn" onClick={() => setCf("")}>Show all</button>}
        <p className="pb-2 text-xs text-slate-500">Lists below are sorted customer-wise.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="card p-4"><div className="text-xs font-medium text-slate-500">With R&amp;D (waiting)</div><div className={`mt-1 text-2xl font-bold ${waiting.length ? "text-sky-700" : "text-slate-900"}`}>{waiting.length}</div></div>
        <div className="card p-4"><div className="text-xs font-medium text-slate-500">In development (RFG)</div><div className="mt-1 text-2xl font-bold text-amber-700">{done.filter((f) => fgStage(f.code) === "Development").length}</div></div>
        <div className="card p-4"><div className="text-xs font-medium text-slate-500">Mass production (FG)</div><div className="mt-1 text-2xl font-bold text-brand-700">{done.filter((f) => fgStage(f.code) === "Mass production").length}</div></div>
      </div>

      {/* upload */}
      <div className="card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-slate-900">Upload EBOM from R&amp;D</h2>
            <p className="text-xs text-slate-500">The Excel R&amp;D mails you (.xlsx), one file per part. PDF also works (read by AI).</p>
          </div>
          <label className="btn-primary cursor-pointer">
            {busy || "⬆ Upload EBOM (Excel / PDF)"}
            <input type="file" className="hidden" accept=".xlsx,.xlsm,.pdf,image/*" disabled={!!busy} onChange={(ev) => { onFile(ev.target.files?.[0]); ev.target.value = ""; }} />
          </label>
        </div>

        {e && bom && (
          <div className="space-y-4 rounded-2xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="chip bg-slate-100 text-slate-700">{e.file}</span>
              {[e.doc, e.rev && "Rev " + e.rev, e.date, e.model && "Model " + e.model].filter(Boolean).join(" · ")}
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="space-y-1 text-xs font-medium text-slate-600">
                Our FG code (SAP code) <Stage code={form.code} />
                <input className="input w-full font-mono" value={form.code} onChange={(x) => setForm({ ...form, code: x.target.value })} />
              </label>
              <label className="space-y-1 text-xs font-medium text-slate-600">
                FG name
                <input className="input w-full" value={form.name} onChange={(x) => setForm({ ...form, name: x.target.value })} />
              </label>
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
                  {bom.lines.map((l) => (
                    <tr key={l.code}>
                      <td className="px-3 py-2 text-xs text-slate-400">{l.sno}</td>
                      <td className="px-3 py-2 font-mono text-xs">{l.code}{l.alt.length > 0 && <div className="text-[11px] text-slate-400">also {l.alt.join(", ")}</div>}</td>
                      <td className="px-3 py-2">{l.name}</td>
                      <td className="px-3 py-2 text-xs text-slate-500">{l.make}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{l.qty} <span className="text-xs text-slate-400">{l.unit}</span></td>
                      <td className="px-3 py-2">{haveCode.has(l.code) ? <span className="chip bg-slate-100 text-slate-600">in system</span> : <span className="chip bg-violet-50 text-violet-700">new part</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {bom.skipped.length > 0 && (
              <p className="text-xs text-amber-800">Not added (no SAP code): {bom.skipped.map((s) => `${s.sno} ${s.desc}`).join("; ")}. Add them in <Link className="underline" href="/masters/parts">Child parts</Link> if you plan them.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" disabled={pending || !form.code.trim() || !form.name.trim() || !bom.lines.length} onClick={save}>
                {pending ? "Saving…" : `Create FG, BOM (${bom.lines.length} parts) and link`}
              </button>
              <button className="btn" onClick={() => setE(null)}>Cancel</button>
            </div>
          </div>
        )}
      </div>

      {/* waiting */}
      <div className="card overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="font-semibold text-slate-900">With R&amp;D: waiting for EBOM ({waiting.length})</h2>
          <p className="text-xs text-slate-500">Parts you sent from Customer requirements (new parts and trials). They leave this list when their EBOM is uploaded.</p>
        </div>
        {waiting.length ? (
          <div className="divide-y divide-slate-100">
            {waiting.map((l, i) => (
              <div key={l.customer_id + l.customer_part_no}>
              {(i === 0 || waiting[i - 1].customer_id !== l.customer_id) && <div className="bg-slate-50 px-5 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">{custName.get(l.customer_id)} · {waiting.filter((x) => x.customer_id === l.customer_id).length}</div>}
              <div className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <span className="rounded-lg bg-sky-50 px-2 py-1 font-mono text-xs font-semibold text-sky-800 ring-1 ring-sky-200">{l.customer_part_no}</span>
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-slate-900">{l.description || "—"}</div>
                  <div className="text-xs text-slate-500">{custName.get(l.customer_id)} · sent {l.rnd_sent_on} · {days(l.rnd_sent_on!)} days waiting</div>
                </div>
                <button className="text-xs text-slate-400 hover:text-rose-600 hover:underline" onClick={() => unsend(l.customer_id, l.customer_part_no)}>Remove from R&amp;D list</button>
              </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="px-5 py-6 text-sm text-slate-500">Nothing with R&amp;D. Send new parts from <Link className="text-brand-700 underline" href="/requirements">Customer requirements</Link>.</p>
        )}
      </div>

      {/* done */}
      <div className="card overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="font-semibold text-slate-900">Created from EBOM ({done.length})</h2>
          <p className="text-xs text-slate-500">Customer part no. = our FG, with its BOM. Upload a newer EBOM (new revision, or FG code for mass production) to update it.</p>
        </div>
        {done.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr><th className="px-5 py-2">Customer part no.</th><th className="px-3 py-2">Our FG</th><th className="px-3 py-2">Dev. / Prod. no.</th><th className="px-3 py-2 text-right">BOM</th><th className="px-3 py-2">EBOM</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {done.map((f, i) => (
                  <Fragment key={f.id}>
                  {(i === 0 || doneCust(done[i - 1]) !== doneCust(f)) && (
                    <tr><td colSpan={5} className="bg-slate-50 px-5 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">{custName.get(doneCust(f)) ?? f.customer ?? "No customer"} · {done.filter((x) => doneCust(x) === doneCust(f)).length}</td></tr>
                  )}
                  <tr>
                    <td className="px-5 py-2">
                      {(linksOf(f.id).length ? linksOf(f.id) : [{ customer_id: "", customer_part_no: f.customer_part_no ?? "—" }]).map((l) => (
                        <div key={l.customer_id + l.customer_part_no}><span className="font-mono text-xs">{l.customer_part_no}</span> <span className="text-xs text-slate-500">{custName.get(l.customer_id) ?? f.customer}</span></div>
                      ))}
                    </td>
                    <td className="px-3 py-2"><div className="font-mono text-xs font-semibold">{f.code}</div><div className="text-xs text-slate-600">{f.name}</div><Stage code={f.code} /></td>
                    <td className="px-3 py-2 font-mono text-xs text-slate-600">{f.dev_no}<div>{f.prod_no}</div></td>
                    <td className="px-3 py-2 text-right tabular-nums">{f.bom} parts</td>
                    <td className="px-3 py-2 text-xs text-slate-500">{f.ebom_ref}</td>
                  </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-5 py-6 text-sm text-slate-500">No EBOM uploaded yet.</p>
        )}
      </div>

      {msg && <div className="fixed bottom-4 right-4 z-50 max-w-md rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg" onClick={() => setMsg("")}>{msg}</div>}
    </div>
  );
}
