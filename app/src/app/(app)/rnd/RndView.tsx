"use client";
import { Fragment, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { saveRows } from "@/app/actions";
import { readScreenshot } from "../requirements/actions";
import { saveEbom, linkByCode } from "./actions";
import { parseEbom, bomLines, fgStage, type Ebom } from "@/lib/ebom";
import { latestDemand, locationName, partKey } from "@/lib/demand";
import { ymOf, ymLabel } from "@/lib/mail-schedule";
import { fmt } from "@/lib/format";
import { followLevel, LEVEL_ORDER, type Level } from "@/lib/followup";
import { LinkPicker, type NewPart, type PartLite } from "../requirements/RequirementsView";
import { PoBox, type Po } from "./PoBox";
import { ChildPartsEditor, blankChild, childLines, type ChildRow } from "@/components/ChildPartsEditor";
import type { DemandData } from "@/lib/data";

export type Fg = { id: string; code: string; name: string; customer: string | null; customer_part_no: string | null; dev_no: string | null; prod_no: string | null; ebom_ref: string | null; bom: number };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const days = (d: string) => Math.round((Date.now() - new Date(d).getTime()) / 864e5);

function Stage({ code }: { code: string }) {
  const s = fgStage(code);
  return s ? <span className={`chip ${s === "Development" ? "bg-amber-50 text-amber-800" : "bg-brand-50 text-brand-700"}`}>{s === "Development" ? "RFG · development" : "FG · mass production"}</span> : null;
}

export type Removal = { product_id: string; part_code: string; part_name: string | null; qty: number | null; reason: string; removed_on: string };

export function RndView({ data, fgs, parts, hasAi, pos, removals }: { data: DemandData; fgs: Fg[]; parts: PartLite[]; hasAi: boolean; pos: Po[]; removals: Removal[] }) {
  const posOf = (customer_id: string, no: string) => pos.filter((p) => p.customer_id === customer_id && partKey(p.customer_part_no) === partKey(no));
  const poStage = (code: string) => (/^RFG/i.test(code.trim()) ? "dev" : "mass") as Po["stage"];
  const partCodes = parts.map((p) => p.code);
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [e, setE] = useState<(Ebom & { file: string }) | null>(null);
  // child parts deleted from the uploaded EBOM: code → reason (saved as a record with the EBOM)
  const [gone, setGone] = useState<Record<string, string>>({});
  const [del, setDel] = useState<{ code: string; name: string; qty: number; unit: string } | null>(null);
  const [reason, setReason] = useState("");
  // child parts added by hand to the uploaded EBOM (missing or wrong in R&D's file)
  const [extra, setExtra] = useState<ChildRow[]>([]);
  const [form, setForm] = useState({ code: "", name: "", customer_id: "", customerPartNo: "" });
  // which customer part the EBOM is being uploaded for (its row shows the preview); "any" = the fallback upload
  const [tgt, setTgt] = useState<{ key: string; customer_id: string; no: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pick = (l: { customer_id: string; customer_part_no: string } | null) => {
    setTgt(l ? { key: l.customer_id + "|" + l.customer_part_no, customer_id: l.customer_id, no: l.customer_part_no } : { key: "any", customer_id: "", no: "" });
    fileRef.current?.click();
  };
  const ebomBtn = (l: { customer_id: string; customer_part_no: string }, label: string) => (
    <button type="button" className="btn-primary whitespace-nowrap px-3 py-1.5 text-xs" disabled={!!busy} onClick={() => pick(l)}>
      {busy && tgt?.key === l.customer_id + "|" + l.customer_part_no ? busy : label}
    </button>
  );
  const [cf, setCf] = useState(""); // customer filter

  const custName = new Map(data.customers.map((c) => [c.id, c.name]));
  const fgById = new Map(fgs.map((f) => [f.id, f]));
  const haveCode = useMemo(() => new Set(partCodes.map((c) => c.toUpperCase())), [partCodes]);
  const linksOf = (id: string) => data.links.filter((l) => l.product_id === id);
  const byCust = (a: string, b: string) => (custName.get(a) ?? "~").localeCompare(custName.get(b) ?? "~");
  const allWaiting = data.links.filter((l) => l.rnd_sent_on && !l.product_id);
  // from an EBOM, or a part no. R&D mailed for a part we sent them
  const allDone = fgs.filter((f) => f.ebom_ref || data.links.some((l) => l.product_id === f.id && l.rnd_sent_on));
  const doneCust = (f: Fg) => linksOf(f.id)[0]?.customer_id ?? data.customers.find((c) => norm(c.name) === norm(f.customer ?? ""))?.id ?? "";
  // customer-wise: grouped by customer, oldest sent first inside each
  const waiting = allWaiting.filter((l) => !cf || l.customer_id === cf).sort((a, b) => byCust(a.customer_id, b.customer_id) || a.rnd_sent_on!.localeCompare(b.rnd_sent_on!));
  const done = allDone.filter((f) => !cf || doneCust(f) === cf).sort((a, b) => byCust(doneCust(a), doneCust(b)) || a.code.localeCompare(b.code));

  // customer parts in schedules with no FG of ours and not yet sent to R&D
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const nowM = ymOf(today);
  const linkRow = new Map(data.links.map((l) => [l.customer_id + "|" + partKey(l.customer_part_no), l]));
  const locById = new Map(data.locations.map((l) => [l.id, l]));
  const demand = useMemo(() => latestDemand(data.schedules, data.lines), [data.schedules, data.lines]);
  const allNew = useMemo(() => {
    const m = new Map<string, { customer_id: string; part: string; desc: string; where: Set<string>; need: Map<number, number> }>();
    for (const d of demand) {
      const k = d.customer_id + "|" + partKey(d.part);
      const l = linkRow.get(k);
      if (l?.product_id || l?.rnd_sent_on) continue;
      const x = m.get(k) ?? { customer_id: d.customer_id, part: d.part, desc: d.desc, where: new Set<string>(), need: new Map<number, number>() };
      const loc = locById.get(d.location_id);
      if (loc) x.where.add(locationName(loc));
      d.cells.forEach((c, iso) => x.need.set(ymOf(iso), (x.need.get(ymOf(iso)) ?? 0) + c.qty));
      x.desc ||= d.desc;
      m.set(k, x);
    }
    return [...m.values()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demand, data.links, data.locations]);
  const newParts = allNew.filter((n) => !cf || n.customer_id === cf).sort((a, b) => byCust(a.customer_id, b.customer_id) || a.part.localeCompare(b.part));
  const firstNeed = (n: (typeof allNew)[number]) => [...n.need].filter(([m, q]) => m >= nowM && q > 0).sort((a, b) => a[0] - b[0])[0];

  const sendRnd = (list: typeof newParts) =>
    start(async () => {
      navigator.clipboard?.writeText(["New customer part numbers — please create part no. in our system:", ...list.map((n) => `${custName.get(n.customer_id)} | ${n.part} | ${n.desc} | ${[...n.where].join(", ")}`)].join("\n")).catch(() => {});
      const r = await saveRows("customer_parts", list.map((n) => ({ customer_id: n.customer_id, customer_part_no: n.part, description: n.desc, rnd_sent_on: today })));
      setMsg(r.ok ? `${list.length} part${list.length > 1 ? "s" : ""} sent to R&D (list copied for your mail).` : "Error: " + r.error);
      if (r.ok) router.refresh();
    });
  const linkTo = (customer_id: string, customer_part_no: string, description: string, code: string, extra?: NewPart) =>
    start(async () => {
      const r = await linkByCode({ customer_id, customer_part_no, description, code, extra });
      setMsg(r.ok ? `${r.created ? "Added and linked" : "Linked"}: ${customer_part_no} = ${r.code}. Upload its EBOM to add the BOM.` : "Error: " + r.error);
      if (r.ok) router.refresh();
    });

  const count = (id: string) => allNew.filter((n) => n.customer_id === id).length + allWaiting.filter((l) => l.customer_id === id).length + allDone.filter((f) => doneCust(f) === id).length;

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
    const row = tgt && tgt.key !== "any" ? tgt : null;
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
          customer_part_no: form.customerPartNo.trim() || null, dev_no: e.devNo || null, prod_no: e.prodNo || null,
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
      setTgt(null);
      router.refresh();
    });

  // ---- daily follow-up (all customers, whatever the filter shows) ----
  const schedCust = new Map(data.schedules.map((x) => [x.id, x.customer_id]));
  const needOf = useMemo(() => {
    const m = new Map<string, { ym: number; qty: number }>(); // first month from now with qty, regular or trial
    for (const l of data.lines) {
      const ym = ymOf(l.month);
      if (ym < nowM || !(l.qty > 0)) continue;
      const k = schedCust.get(l.schedule_id) + "|" + partKey(l.customer_part_no);
      const had = m.get(k);
      if (!had || ym < had.ym) m.set(k, { ym, qty: l.qty });
      else if (ym === had.ym) had.qty += l.qty;
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.lines, data.schedules, nowM]);
  const follow = allWaiting
    .map((l) => {
      const need = needOf.get(l.customer_id + "|" + partKey(l.customer_part_no)) ?? null;
      return { l, need, ...followLevel({ rnd_sent_on: l.rnd_sent_on!, rnd_followup_on: l.rnd_followup_on, rnd_followups: l.rnd_followups }, today, need?.ym ?? null) };
    })
    .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || (a.need?.ym ?? 1e9) - (b.need?.ym ?? 1e9) || b.waiting - a.waiting);
  const due = follow.filter((f) => f.level !== "done");
  const followOf = new Map(follow.map((f) => [f.l.customer_id + "|" + f.l.customer_part_no, f]));
  const [notes, setNotes] = useState<Record<string, string>>({});
  const followUp = (list: typeof follow, label: string) =>
    start(async () => {
      const r = await saveRows("customer_parts", list.map(({ l }) => {
        const k = l.customer_id + "|" + l.customer_part_no;
        return { customer_id: l.customer_id, customer_part_no: l.customer_part_no, rnd_followup_on: today, rnd_followups: (l.rnd_followups ?? 0) + 1, rnd_note: notes[k]?.trim() || l.rnd_note || null };
      }));
      setMsg(r.ok ? label : "Error: " + r.error);
      if (r.ok) { setNotes({}); router.refresh(); }
    });
  const copyMail = () => {
    const txt = [
      "Dear R&D team,",
      "",
      "Gentle reminder: please share our part no. / EBOM for the parts below.",
      "",
      ...due.map(({ l, need, waiting }) => `- ${custName.get(l.customer_id)} | ${l.customer_part_no} | ${l.description ?? ""} | with R&D since ${l.rnd_sent_on} (${waiting} days)${need ? ` | customer needs ${fmt(need.qty)} in ${ymLabel(need.ym)}` : ""}`),
      "",
      "Please confirm the expected date.",
    ].join("\n");
    navigator.clipboard?.writeText(txt).catch(() => {});
    followUp(due, `Follow-up mail copied for ${due.length} part${due.length > 1 ? "s" : ""}; all marked followed up today.`);
  };

  const unsend = (customer_id: string, customer_part_no: string) =>
    start(async () => {
      const r = await saveRows("customer_parts", [{ customer_id, customer_part_no, rnd_sent_on: null }]);
      if (r.ok) router.refresh();
      else setMsg("Error: " + r.error);
    });

  const preview = e && bom ? (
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
            {tgt && tgt.key !== "any" && e.customerPartNo && partKey(e.customerPartNo) !== partKey(tgt.no) && (
              <div className="rounded-xl border-2 border-rose-500 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-800">✕ This EBOM says customer part no. <span className="font-mono">{e.customerPartNo}</span>, but you uploaded it for <span className="font-mono">{tgt.no}</span>. Check it is the right file.</div>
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
  ) : null;

  return (
    <div className="space-y-4">
      <input ref={fileRef} type="file" className="hidden" accept=".xlsx,.xlsm,.pdf,image/*" onChange={(ev) => { onFile(ev.target.files?.[0]); ev.target.value = ""; }} />
      {/* daily follow-up alert: all companies */}
      {follow.length > 0 && (() => {
        const urgent = due.filter((f) => f.level === "urgent").length;
        const tone = !due.length ? "green" : urgent ? "red" : "amber";
        const T = {
          green: { box: "border-emerald-200 bg-emerald-50", head: "text-emerald-900", sub: "text-emerald-800/80", icon: "bg-emerald-600" },
          amber: { box: "border-amber-300 bg-amber-50", head: "text-amber-950", sub: "text-amber-900/80", icon: "bg-amber-500" },
          red: { box: "border-rose-300 bg-rose-50", head: "text-rose-950", sub: "text-rose-900/80", icon: "bg-rose-600" },
        }[tone];
        const chip: Record<Level, [string, string]> = {
          urgent: ["Urgent: customer needs it soon", "bg-rose-600 text-white"],
          escalate: ["Escalate to R&D head", "bg-orange-500 text-white"],
          due: ["Follow up today", "bg-amber-200 text-amber-950"],
          done: ["Done today", "bg-emerald-100 text-emerald-800"],
        };
        return (
          <div className={`overflow-hidden rounded-2xl border-2 shadow-sm ${T.box}`}>
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div className="flex items-center gap-3">
                <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl text-xl font-bold text-white ${T.icon}`}>{due.length ? "!" : "✓"}</span>
                <div>
                  <div className={`text-base font-semibold ${T.head}`}>
                    {due.length ? `Follow up with R&D today: ${due.length} part${due.length > 1 ? "s" : ""}` : `All R&D follow-ups done today (${follow.length})`}
                  </div>
                  <div className={`text-xs ${T.sub}`}>
                    {due.length
                      ? [urgent && `${urgent} urgent`, due.filter((f) => f.level === "escalate").length && `${due.filter((f) => f.level === "escalate").length} to escalate`, "all companies", "until our part no. comes"].filter(Boolean).join(" · ")
                      : "Next follow-up tomorrow. Parts stay here until their EBOM is uploaded."}
                  </div>
                </div>
              </div>
              {due.length > 0 && <button className="btn-primary" disabled={pending} onClick={copyMail}>Copy follow-up mail ({due.length}) &amp; mark done</button>}
            </div>
            {due.length > 0 && (
              <div className="max-h-[28rem] divide-y divide-black/5 overflow-auto border-t border-black/5 bg-white/70">
                {due.map((f) => {
                  const { l, need, waiting, level } = f;
                  const k = l.customer_id + "|" + l.customer_part_no;
                  return (
                    <div key={k} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3">
                      <div className="min-w-64 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-lg bg-white px-2 py-0.5 font-mono text-sm font-semibold text-slate-900 ring-1 ring-slate-300">{l.customer_part_no}</span>
                          <span className="text-sm font-medium text-slate-800">{custName.get(l.customer_id)}</span>
                          <span className={`chip ${chip[level][1]}`}>{chip[level][0]}</span>
                        </div>
                        <div className="mt-1 text-sm text-slate-700">{l.description || "—"}</div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          With R&amp;D <b className={waiting > 7 ? "text-rose-700" : "text-slate-700"}>{waiting} day{waiting === 1 ? "" : "s"}</b> (sent {l.rnd_sent_on})
                          {" · "}followed up {l.rnd_followups ?? 0}×{l.rnd_followup_on ? `, last ${l.rnd_followup_on}` : ""}
                          {need && <> · customer needs <b className="text-slate-700">{fmt(need.qty)}</b> in {ymLabel(need.ym)}</>}
                        </div>
                        {l.rnd_note && <div className="mt-1 text-xs italic text-slate-600">R&amp;D said: “{l.rnd_note}”</div>}
                      </div>
                      <div className="flex w-full gap-2 sm:w-auto">
                        <input className="input min-w-0 flex-1 py-1.5 text-xs sm:w-56" placeholder="R&D reply (optional)" value={notes[k] ?? ""} onChange={(x) => setNotes({ ...notes, [k]: x.target.value })} onKeyDown={(x) => x.key === "Enter" && followUp([f], `Followed up ${l.customer_part_no}.`)} />
                        <button className="btn shrink-0 border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50" disabled={pending} onClick={() => followUp([f], `Followed up ${l.customer_part_no}.`)}>Followed up ✓</button>
                      </div>
                      <div className="w-full sm:w-auto">
                        <LinkPicker products={data.products} parts={parts} disabled={pending} desc={l.description ?? ""} onLink={(code, extra) => linkTo(l.customer_id, l.customer_part_no, l.description ?? "", code, extra)} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      <div className="card flex flex-wrap items-end gap-3 p-4">
        <label className="space-y-1 text-xs font-medium text-slate-600">
          Customer
          <select className="input block min-w-64" value={cf} onChange={(x) => setCf(x.target.value)}>
            <option value="">All customers ({allNew.length + allWaiting.length + allDone.length})</option>
            {data.customers.filter((c) => count(c.id)).map((c) => <option key={c.id} value={c.id}>{c.name} ({count(c.id)})</option>)}
          </select>
        </label>
        {cf && <button className="btn" onClick={() => setCf("")}>Show all</button>}
        <p className="pb-2 text-xs text-slate-500">Lists below are sorted customer-wise.</p>
      </div>
      <datalist id="part-list">
        {parts.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
      </datalist>
      <datalist id="fg-list">
        {data.products.map((p) => <option key={p.id} value={`${p.code} · ${p.name}`} />)}
      </datalist>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card p-4"><div className="text-xs font-medium text-slate-500">New: not sent to R&amp;D</div><div className={`mt-1 text-2xl font-bold ${newParts.length ? "text-rose-600" : "text-slate-900"}`}>{newParts.length}</div></div>
        <div className="card p-4"><div className="text-xs font-medium text-slate-500">With R&amp;D (waiting)</div><div className={`mt-1 text-2xl font-bold ${waiting.length ? "text-sky-700" : "text-slate-900"}`}>{waiting.length}</div></div>
        <div className="card p-4"><div className="text-xs font-medium text-slate-500">In development (RFG)</div><div className="mt-1 text-2xl font-bold text-amber-700">{done.filter((f) => fgStage(f.code) === "Development").length}</div></div>
        <div className="card p-4"><div className="text-xs font-medium text-slate-500">Mass production (FG)</div><div className="mt-1 text-2xl font-bold text-brand-700">{done.filter((f) => fgStage(f.code) === "Mass production").length}</div></div>
      </div>

      {newParts.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-rose-50 to-white px-5 py-4">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-rose-100 text-lg font-bold text-rose-700">{newParts.length}</span>
              <div>
                <div className="font-semibold text-rose-900">Customer part{newParts.length > 1 ? "s" : ""} not in our system</div>
                <div className="text-xs text-rose-700/80">From customer schedules. New part: send to R&amp;D. Already exists under another number? Link it on the right.</div>
              </div>
            </div>
            <button className="btn-primary" disabled={pending} onClick={() => sendRnd(newParts)}>Send all {newParts.length} to R&amp;D (copy list)</button>
          </div>
          <div className="max-h-[32rem] divide-y divide-rose-100 overflow-auto">
            {newParts.map((n, i) => {
              const need = firstNeed(n);
              return (
                <div key={n.customer_id + n.part}>
                  {!cf && (i === 0 || newParts[i - 1].customer_id !== n.customer_id) && <div className="bg-rose-50/60 px-5 py-1.5 text-xs font-semibold uppercase tracking-wide text-rose-800">{custName.get(n.customer_id)} · {newParts.filter((x) => x.customer_id === n.customer_id).length}</div>}
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3.5">
                    <div className="min-w-60 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="whitespace-nowrap rounded-lg bg-rose-50 px-2 py-1 font-mono text-sm font-semibold text-rose-700 ring-1 ring-rose-200">{n.part}</span>
                        <span className="text-sm font-medium text-slate-800">{custName.get(n.customer_id)}</span>
                      </div>
                      <div className="mt-1.5 text-sm text-slate-700">{n.desc || <span className="text-slate-400">No description in the mail</span>}</div>
                      <div className="mt-1 text-xs text-slate-500">
                        Delivered to {[...n.where].join(", ")}
                        {need && <> · <b className="text-slate-700">{fmt(need[1])}</b> needed in {ymLabel(need[0])}</>}
                      </div>
                    </div>
                    <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
                      <button className="btn border-sky-300 text-sky-800" disabled={pending} onClick={() => sendRnd([n])}>Send to R&amp;D</button>
                      <div>
                        <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">Already exists? Link to our part</div>
                        <LinkPicker products={data.products} parts={parts} disabled={pending} desc={n.desc} onLink={(code, extra) => linkTo(n.customer_id, n.part, n.desc, code, extra)} />
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
                    {ebomBtn({ customer_id: n.customer_id, customer_part_no: n.part }, "⬆ Upload EBOM")}
                    <span className="text-[11px] text-slate-400">R&amp;D already sent the EBOM for {n.part}? Upload it: the FG and BOM are made and linked</span>
                  </div>
                  {tgt?.key === n.customer_id + "|" + n.part && <div className="px-5 pb-4">{preview}</div>}
                </div>
              );
            })}
          </div>
        </div>
      )}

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
                <div className="min-w-60 flex-1">
                  <div className="font-medium text-slate-900">{l.description || "—"}</div>
                  <div className="text-xs text-slate-500">{custName.get(l.customer_id)} · sent {l.rnd_sent_on} · {days(l.rnd_sent_on!)} days waiting · followed up {l.rnd_followups ?? 0}×{l.rnd_followup_on ? `, last ${l.rnd_followup_on}` : ""}</div>
                  {l.rnd_note && <div className="text-xs italic text-slate-600">R&amp;D said: “{l.rnd_note}”</div>}
                </div>
                <div className="w-full sm:w-auto">
                  <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">R&amp;D mailed the part no.? Add it</div>
                  <LinkPicker products={data.products} parts={parts} disabled={pending} desc={l.description ?? ""} onLink={(code, extra) => linkTo(l.customer_id, l.customer_part_no, l.description ?? "", code, extra)} />
                </div>
                {followOf.get(l.customer_id + "|" + l.customer_part_no)?.level === "done" ? <span className="chip bg-emerald-50 text-emerald-700">Followed up today</span> : <span className="chip bg-amber-50 text-amber-800">Follow-up due</span>}
                <button className="text-xs text-slate-400 hover:text-rose-600 hover:underline" onClick={() => unsend(l.customer_id, l.customer_part_no)}>Remove from R&amp;D list</button>
              </div>
              <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
                {ebomBtn(l, "⬆ Upload EBOM")}
                <span className="text-[11px] text-slate-400">R&amp;D&apos;s Excel (or PDF) for {l.customer_part_no}</span>
              </div>
              {tgt?.key === l.customer_id + "|" + l.customer_part_no && <div className="px-5 pb-4">{preview}</div>}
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
          <h2 className="font-semibold text-slate-900">Part no. received from R&amp;D ({done.length})</h2>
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
                  <tr className="border-b-0">
                    <td className="px-5 py-2">
                      {(linksOf(f.id).length ? linksOf(f.id) : [{ customer_id: "", customer_part_no: f.customer_part_no ?? "—" }]).map((l) => (
                        <div key={l.customer_id + l.customer_part_no}><span className="font-mono text-xs">{l.customer_part_no}</span> <span className="text-xs text-slate-500">{custName.get(l.customer_id) ?? f.customer}</span></div>
                      ))}
                    </td>
                    <td className="px-3 py-2"><div className="font-mono text-xs font-semibold">{f.code}</div><div className="text-xs text-slate-600">{f.name}</div><Stage code={f.code} />
                      {removals.filter((r) => r.product_id === f.id).map((r) => (
                        <div key={r.part_code + r.removed_on} className="mt-1 max-w-72 rounded-lg bg-rose-50 px-2 py-1 text-[11px] text-rose-900">
                          🗑 <span className="font-mono">{r.part_code}</span> {r.part_name} deleted {r.removed_on.split("-").reverse().join(".")}: <i>{r.reason}</i>
                        </div>
                      ))}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-slate-600">{f.dev_no}<div>{f.prod_no}</div></td>
                    <td className="px-3 py-2 text-right tabular-nums">{f.bom ? `${f.bom} parts` : <span className="chip bg-amber-50 text-amber-800">No BOM yet</span>}</td>
                    <td className="px-3 py-2 text-xs text-slate-500">{f.ebom_ref ?? "Part no. from R&D mail: upload the EBOM for the BOM"}</td>
                  </tr>
                  {linksOf(f.id).map((l) => (
                    <tr key={"po" + l.customer_part_no} className="!border-t-0">
                      <td colSpan={5} className="px-5 pb-3 pt-0">
                        <div className="flex flex-wrap items-start gap-3 rounded-xl bg-slate-50 px-3 py-2">
                          <span className="pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Customer PO{linksOf(f.id).length > 1 ? ` · ${l.customer_part_no}` : ""}</span>
                          <div className="min-w-0 flex-1"><PoBox customerId={l.customer_id} custPartNo={l.customer_part_no} pos={posOf(l.customer_id, l.customer_part_no)} hasAi={hasAi} stage={poStage(f.code)} /></div>
                          {ebomBtn(l, "⬆ Upload new EBOM")}
                        </div>
                        {tgt?.key === l.customer_id + "|" + l.customer_part_no && <div className="mt-3">{preview}</div>}
                      </td>
                    </tr>
                  ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-5 py-6 text-sm text-slate-500">No EBOM uploaded yet.</p>
        )}
      </div>

      {/* EBOM for a part not in the lists */}
      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500">EBOM for a part that is not in the lists above? Upload it here (Excel, or PDF read by AI).</p>
          <button className="btn px-3 py-1.5 text-xs" disabled={!!busy} onClick={() => pick(null)}>{busy && tgt?.key === "any" ? busy : "⬆ Upload EBOM (other part)"}</button>
        </div>
        {tgt?.key === "any" && preview}
      </div>

      {msg && <div className="fixed bottom-4 right-4 z-50 max-w-md rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg" onClick={() => setMsg("")}>{msg}</div>}
    </div>
  );
}
