"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { saveRows } from "@/app/actions";
import { saveSchedule, readScreenshot } from "../actions";
import { shrink } from "../../rnd/PoBox";
import { parseText, parseGrid, mailMeta, matchProduct, ymOf, ymIso, ymLabel, type ReqTable } from "@/lib/mail-schedule";
import { parseCsv } from "@/lib/stock-file";
import { latestDemand, locationName, partKey } from "@/lib/demand";
import type { Product } from "@/lib/engine";
import type { DemandData } from "@/lib/data";
import { fmt } from "@/lib/format";
import { LocationForm, LocationCard, ShipCard, blankLoc, storeLocation, type LocDraft } from "../../customers/CustomersEditor";

type Found = { name: string; t: ReqTable };
type TrialRow = { part: string; desc: string; qty: string; month: string }; // month "YYYY-MM"
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const has = (hay: string, needle: string | null) => !!needle && needle.trim().length >= 3 && hay.toLowerCase().includes(needle.trim().toLowerCase());

/** Tables pasted from a mail / Word / Excel as HTML: real cells, blanks kept. Innermost tables only (Outlook wraps layouts in tables). */
function htmlGrids(html: string): string[][][] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return [...doc.querySelectorAll("table")]
    .filter((t) => !t.querySelector("table"))
    .map((t) => [...t.rows].map((r) => [...r.cells].flatMap((c) => [c.textContent ?? "", ...Array(Math.max(0, c.colSpan - 1)).fill("")])));
}

function Step({ n, title, children, done, summary, onOpen }: { n: number; title: string; children: React.ReactNode; done?: boolean; summary?: React.ReactNode; onOpen?: () => void }) {
  if (done && summary)
    return (
      <div id={`step-${n}`} className="card flex scroll-mt-4 flex-wrap items-center gap-3 py-3">
        <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-600 text-sm font-semibold text-white">✓</span>
        <span className="text-sm font-semibold text-slate-900">{title}</span>
        <span className="min-w-0 flex-1 truncate text-sm text-slate-600">{summary}</span>
        {onOpen && <button type="button" className="text-sm font-medium text-brand-700 hover:underline" onClick={onOpen}>Change</button>}
      </div>
    );
  return (
    <div id={`step-${n}`} className="card scroll-mt-4 space-y-3">
      <div className="flex items-center gap-3">
        <span className={`grid h-7 w-7 place-items-center rounded-full text-sm font-semibold ${done ? "bg-brand-600 text-white" : "bg-brand-800 text-white ring-4 ring-brand-100"}`}>{done ? "✓" : n}</span>
        <h2 className="font-semibold text-slate-900">{title}</h2>
      </div>
      {children}
    </div>
  );
}

export function UploadWizard({ data, hasAi, initialCustomer = "", initialKind = "schedule" }: { data: DemandData; hasAi: boolean; initialCustomer?: string; initialKind?: "schedule" | "trial" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [text, setText] = useState("");
  const [found, setFound] = useState<Found[] | null>(null); // from HTML paste / Excel; null = read the text
  const [ti, setTi] = useState(0);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [mode, setMode] = useState<"existing" | "new">(data.customers.length ? "existing" : "new");
  const [custId, setCustId] = useState(initialCustomer);
  const [newCust, setNewCust] = useState({ name: "", domains: "" });
  const [plantLoc, setPlantLoc] = useState<Record<string, string>>({});
  const [newLoc, setNewLoc] = useState<LocDraft | null>(null);
  const [pick, setPick] = useState<Record<number, string>>({});
  const [received, setReceived] = useState("");
  const [msg, setMsg] = useState("");
  // null = automatic: Development when none of the parts is in our system, else Regular
  const [kindPick, setKind] = useState<"schedule" | "trial" | null>(initialKind === "trial" ? "trial" : null);
  const [drag, setDrag] = useState(false);
  const [open, setOpen] = useState<Record<number, boolean>>({}); // done steps the user opened again
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const t0 = Date.now();
    const id = setInterval(() => setSecs(Math.round((Date.now() - t0) / 1000)), 500);
    return () => { clearInterval(id); setSecs(0); };
  }, [busy]);
  const [shipPick, setShipPick] = useState<Record<string, string>>({}); // plant -> ship_to id, "__self" or "__new"
  const [newShip, setNewShip] = useState({ company: "", address: "", gstin: "" });
  const [trialRows, setTrialRows] = useState<TrialRow[] | null>(null); // null = taken from the mail
  const asTrial = kindPick === "trial"; // how the mail is read (a trial mail may have one Qty column, no months)

  const meta = useMemo(() => mailMeta(text), [text]);
  const ref = ymOf(meta.sent ?? today());
  const textTable = useMemo(() => (found || !text.trim() ? null : parseText(text, ref, asTrial)), [found, text, ref, asTrial]);
  const tables: Found[] = found ?? (textTable ? [{ name: "Pasted text", t: textTable }] : []);
  const parsed = tables[Math.min(ti, tables.length - 1)]?.t ?? null;

  const autoCust = data.customers.find((c) => (c.mail_domains ?? "").toLowerCase().split(/[,;\s]+/).filter(Boolean).some((d) => meta.domains.includes(d)));
  const cid = custId || autoCust?.id || "";
  const links = new Map(data.links.filter((l) => l.customer_id === cid).map((l) => [partKey(l.customer_part_no), l]));
  const products = data.products as unknown as Product[];
  const inSystem = (part: string) => !!links.get(partKey(part))?.product_id || !!matchProduct(part, products);
  // once the customer is known: no part of the mail in our system → Development
  const allNew = !!cid && !!parsed?.rows.length && parsed.rows.every((r) => !inSystem(r.part));
  const kind = kindPick ?? (allNew ? "trial" : "schedule");
  const trial = kind === "trial";

  // trial: an editable part list (from the mail, or typed), one needed-by month per part
  const trialList: TrialRow[] =
    trialRows ??
    (parsed?.rows ?? []).map((r) => {
      const j = Math.max(0, r.qty.findIndex((q) => q != null && q > 0));
      return { part: r.part, desc: r.desc, qty: String(r.qty[j] ?? ""), month: ymIso(parsed!.months[j]).slice(0, 7) };
    });
  const setTrial = (i: number, patch: Partial<TrialRow>) => setTrialRows(trialList.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const trialTable = useMemo((): ReqTable | null => {
    const ok = trialList.filter((r) => r.part.trim() && Number(r.qty) > 0 && r.month);
    if (!ok.length) return null;
    const months = [...new Set(ok.map((r) => ymOf(r.month + "-01")))].sort((a, b) => a - b);
    return {
      months,
      labels: months.map(ymLabel),
      warnings: [],
      rows: ok.map((r) => ({ part: r.part.trim(), desc: r.desc.trim(), plant: "", qty: months.map((m) => (m === ymOf(r.month + "-01") ? Number(r.qty) : null)), cutoff: months.map(() => false) })),
    };
  }, [trialList]);
  const t = trial ? trialTable : parsed;

  const cust = data.customers.find((c) => c.id === cid);
  const locs = data.locations.filter((l) => l.customer_id === cid);
  const plants = t ? [...new Set(t.rows.map((r) => r.plant))] : [];
  const head = (meta.subject + "\n" + text.slice(0, 1500)).toLowerCase();
  const locFor = (plant: string) =>
    plantLoc[plant] === "__new" ? "" : plantLoc[plant] ?? (locs.length === 1 ? locs[0].id : (locs.find((l) => has(plant || head, l.plant)) ?? locs.find((l) => has(plant || head, l.city)))?.id ?? "");

  const rowInfo = (t?.rows ?? []).map((r, i) => {
    const link = links.get(partKey(r.part));
    const guess = link ? null : matchProduct(r.part, products);
    const chosen = i in pick ? pick[i] : (link ? link.product_id ?? "" : guess?.id ?? "");
    return { r, link, chosen, state: chosen ? (link?.product_id === chosen ? "linked" : "check") : "new" };
  });
  const now = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of latestDemand(data.schedules, data.lines)) for (const [month, c] of d.cells) m.set(d.location_id + "|" + partKey(d.part) + "|" + month, c.qty);
    return m;
  }, [data.schedules, data.lines]);
  const fg = new Map(data.products.map((p) => [p.id, p]));
  // dispatch to: one of the location's companies, or the location itself. One company: picked for you.
  const partiesOf = (locId: string) => data.shipTos.filter((s) => s.location_id === locId);
  const shipFor = (plant: string): string | undefined => {
    const ps = partiesOf(locFor(plant));
    return shipPick[plant] ?? (ps.length === 1 ? ps[0].id : ps.length === 0 ? "__self" : undefined);
  };
  const missingLoc = plants.some((p) => !locFor(p) || !shipFor(p) || shipFor(p) === "__new");
  const newParts = rowInfo.filter((x) => x.state === "new").length;

  // ---------- reading the input ----------
  const takeGrids = (grids: unknown[][][], names: string[], r: number) => {
    const list = grids.map((g, i) => ({ name: names[i], t: parseGrid(g, r, asTrial) })).filter((x): x is Found => !!x.t && x.t.rows.length > 0);
    setFound(list.length ? list : null);
    setTi(0);
    setPick({});
    return list.length;
  };
  // a screenshot (Win+Shift+S) pasted in the box, or from the Paste screenshot button: read by AI
  const shot = (b: Blob, type: string) => onFile(new File([b], `Schedule screenshot ${today()}.${type.split("/")[1]?.replace("jpeg", "jpg") || "png"}`, { type }));
  const fromClipboard = async () => {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith("image/"));
        if (type) return shot(await item.getType(type), type);
      }
      setErr("No screenshot copied. Press Win+Shift+S, select the schedule table, then click Paste screenshot.");
    } catch {
      setErr("Click in the box above and press Ctrl+V to paste the screenshot.");
    }
  };
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const img = [...e.clipboardData.files].find((x) => x.type.startsWith("image/"));
    if (img && !e.clipboardData.getData("text/plain")) {
      e.preventDefault();
      return shot(img, img.type);
    }
    const html = e.clipboardData.getData("text/html");
    const plain = e.clipboardData.getData("text/plain");
    setFound(null);
    setPick({});
    setTrialRows(null);
    if (!html.includes("<table")) return; // plain text: the textarea takes it
    const grids = htmlGrids(html);
    takeGrids(grids, grids.map((_, i) => `Table ${i + 1}`), ymOf(mailMeta(plain).sent ?? today()));
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setOpen({});
    setErr("");
    setFound(null);
    setPick({});
    setTrialRows(null);
    try {
      if (/\.(xlsx|xlsm)$/i.test(f.name)) {
        setBusy("Reading Excel…");
        const [{ default: ExcelJS }, { sheetToRows }] = await Promise.all([import("exceljs"), import("@/lib/excel-import")]);
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(await f.arrayBuffer());
        setText(`(Excel file: ${f.name})`);
        if (!takeGrids(wb.worksheets.map((ws) => sheetToRows(ws)), wb.worksheets.map((ws) => ws.name), ymOf(today()))) setErr("No sheet with a part-number column and month columns was found.");
      } else if (/\.csv$/i.test(f.name)) {
        setText(`(CSV file: ${f.name})`);
        if (!takeGrids([parseCsv(await f.text())], [f.name], ymOf(today()))) setErr("No part-number and month columns found in this CSV.");
      } else if (/\.(txt|eml)$/i.test(f.name)) {
        setText(await f.text());
      } else if (/^image\/|application\/pdf/.test(f.type)) {
        if (!hasAi) return setErr("Reading screenshots needs the Gemini key on the server. Paste the mail text instead.");
        if (f.type.startsWith("image/")) f = await shrink(f);
        if (f.size > 3.8e6) return setErr("File is over 3.8 MB. Crop the screenshot to the table and try again.");
        setBusy("Reading the screenshot with AI");
        const fd = new FormData();
        fd.append("file", f);
        const r = await readScreenshot(fd);
        if (!r.ok) setErr(r.error ?? "Could not read it.");
        else setText(r.text ?? "");
      } else setErr("Word files: open the mail or file, select all (Ctrl+A), copy (Ctrl+C) and paste it in the box.");
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy("");
    }
  };

  // ---------- saving ----------
  const createCustomer = () =>
    start(async () => {
      const id = crypto.randomUUID();
      const r = await saveRows("customers", [{ id, name: newCust.name.trim(), mail_domains: newCust.domains.trim() || meta.domains[0] || null }]);
      if (!r.ok) return setMsg("Error: " + r.error);
      setCustId(id);
      setMode("existing");
      setPlantLoc({ [plants[0]]: "__new" }); // a new customer has no locations yet: open the form
      setNewLoc({ ...blankLoc(), plant: plants[0] });
      router.refresh();
    });
  const createLocation = (forPlant: string) =>
    start(async () => {
      if (!newLoc) return;
      const r = await storeLocation(null, cid, newLoc);
      if (!r.ok) return setMsg("Error: " + r.error);
      setPlantLoc({ ...plantLoc, [forPlant]: r.id });
      setNewLoc(null);
      router.refresh();
    });
  const createShip = (forPlant: string) =>
    start(async () => {
      const id = crypto.randomUUID();
      const r = await saveRows("ship_to_parties", [{ id, location_id: locFor(forPlant), company: newShip.company.trim(), address: newShip.address.trim() || null, gstin: newShip.gstin.trim() || null }]);
      if (!r.ok) return setMsg("Error: " + r.error);
      setShipPick({ ...shipPick, [forPlant]: id });
      setNewShip({ company: "", address: "", gstin: "" });
      router.refresh();
    });
  const confirmSave = () =>
    start(async () => {
      if (!t || !cid) return;
      const lines = new Map<string, Parameters<typeof saveSchedule>[0]["lines"][number]>();
      for (const r of t.rows)
        t.months.forEach((m, j) => {
          const q = r.qty[j];
          if (q == null) return;
          const location_id = locFor(r.plant);
          const ship = shipFor(r.plant);
          const ship_to_id = ship && !ship.startsWith("__") ? ship : null;
          const key = location_id + "|" + r.part + "|" + m;
          const prev = lines.get(key);
          lines.set(key, { location_id, ship_to_id, customer_part_no: r.part, description: r.desc, month: ymIso(m), qty: (prev?.qty ?? 0) + q, firm: j === 0, cutoff: r.cutoff[j] });
        });
      const seen = new Set<string>();
      const linkRows = rowInfo.filter((x) => !seen.has(x.r.part) && seen.add(x.r.part)).map((x) => ({ customer_part_no: x.r.part, product_id: x.chosen || null, description: x.r.desc }));
      const res = await saveSchedule({ customer_id: cid, received_on: received || meta.sent || today(), subject: meta.subject, kind, lines: [...lines.values()], links: linkRows });
      if (!res.ok) return setMsg("Error: " + res.error);
      // development (or every part new) → R&D new parts; regular → Regular parts
      router.push(trial || rowInfo.every((x) => x.state === "new") ? "/rnd" : "/regular");
    });

  const step1 = !!t;
  const step2 = !!cust;
  const step3 = step2 && !missingLoc;
  const ready = !!t && step3 && !pending;
  const nextStep = !step1 ? 1 : !step2 ? 3 : !step3 ? 4 : 5; // 2 = the parts list, shown as soon as the mail is read
  // when a step is done, bring the next one into view
  const lastNext = useRef(nextStep);
  useEffect(() => {
    // just read → the parts list; all set → back to the parts list to check; else the next open step
    const to = lastNext.current === 1 || nextStep === 5 ? 2 : nextStep;
    if (nextStep > lastNext.current) setTimeout(() => document.getElementById(`step-${to}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
    lastNext.current = nextStep;
  }, [nextStep]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && ready) { e.preventDefault(); confirmSave(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  const linkedN = rowInfo.filter((x) => x.state === "linked").length;
  const goesTo = trial || (rowInfo.length > 0 && rowInfo.every((x) => x.state === "new")) ? "R&D new parts" : "Regular parts";
  const fold = (n: number, done: boolean) => done && !open[n];
  const reopen = (n: number) => () => { setOpen({ ...open, [n]: true }); setTimeout(() => document.getElementById(`step-${n}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); };

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-x-6 gap-y-3 py-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
          {([
            ["schedule", "Regular schedule", "Customer's monthly requirement and forecast. Goes into totals, the plan and Regular parts."],
            ["trial", "Development", "New parts not in our system yet (trial / development). They go to R&D new parts; kept apart from the plan."],
          ] as const).map(([k, label, tip]) => (
            <button
              key={k}
              type="button"
              title={tip}
              onClick={() => { setKind(k); setTrialRows(null); setPick({}); }}
              className={`flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-sm font-medium transition ${kind === k ? (k === "trial" ? "bg-amber-500 text-white shadow-sm" : "bg-brand-800 text-white shadow-sm") : "text-slate-600 hover:text-slate-900"}`}
            >
              {label}
              {k === kind && !kindPick && allNew && <span className="rounded bg-white/25 px-1 text-[10px] uppercase">auto</span>}
            </button>
          ))}
        </div>
        <ol className="flex flex-1 flex-wrap items-center gap-1 text-xs">
          {["Mail or file", t ? `Parts (${t.rows.length})` : "Parts", "Customer", "Delivery"].map((label, i) => {
            const n = i + 1, done = n < nextStep, cur = n === nextStep;
            return (
              <li key={n} className="flex items-center gap-1">
                {i > 0 && <span className={`h-px w-5 ${done || cur ? "bg-brand-400" : "bg-slate-200"}`} />}
                <button type="button" disabled={n > nextStep || (n === 2 && !t)} onClick={() => document.getElementById(`step-${n}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                  className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 ${cur ? "bg-brand-800 font-semibold text-white" : done ? "bg-brand-50 text-brand-800 hover:bg-brand-100" : "text-slate-400"}`}>
                  <span className={`grid h-4 w-4 place-items-center rounded-full text-[10px] ${cur ? "bg-white text-brand-800" : done ? "bg-brand-600 text-white" : "bg-slate-200 text-slate-500"}`}>{done ? "✓" : n}</span>
                  {label}
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {!kindPick && allNew && (
        <p className="rounded-xl bg-sky-50 px-4 py-2 text-sm text-sky-900">
          Switched to <b>Development</b>: none of the {parsed!.rows.length} part{parsed!.rows.length > 1 ? "s" : ""} is in our system for {data.customers.find((c) => c.id === cid)?.name}. They will go to R&amp;D new parts.{" "}
          <button className="underline" onClick={() => setKind("schedule")}>Keep it as Regular</button>
        </p>
      )}

      <div
        className={`rounded-2xl transition ${drag ? "ring-4 ring-brand-400 ring-offset-2" : ""}`}
        onDragOver={(e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); setDrag(true); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false); }}
        onDrop={(e) => { const f = e.dataTransfer.files[0]; setDrag(false); if (f) { e.preventDefault(); onFile(f); } }}
      >
      <Step n={1} title={trial ? "Paste the development mail, or type the new parts" : "Paste the mail or upload the file"} done={step1}
        summary={!trial && fold(1, step1) && t && <>{t.rows.length} part{t.rows.length > 1 ? "s" : ""} · {ymLabel(t.months[0])}–{ymLabel(t.months[t.months.length - 1])}{meta.subject && <> · <b className="font-medium text-slate-700">{meta.subject}</b></>}{meta.domains[0] && <> · from {meta.domains[0]}</>}</>}
        onOpen={reopen(1)}>
        {!text && !busy && (
          <div className="grid gap-3 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/60 p-6 text-center sm:grid-cols-3">
            <div className="space-y-1 rounded-xl bg-white p-4 shadow-sm">
              <div className="text-2xl">✉️</div>
              <div className="text-sm font-semibold text-slate-800">Paste the mail</div>
              <div className="text-xs text-slate-500">In the mail: Ctrl+A, Ctrl+C. Here: click the box below, Ctrl+V</div>
            </div>
            <button type="button" disabled={!hasAi} onClick={fromClipboard} className="space-y-1 rounded-xl bg-white p-4 shadow-sm transition hover:ring-2 hover:ring-brand-300 disabled:opacity-50">
              <div className="text-2xl">📋</div>
              <div className="text-sm font-semibold text-slate-800">Paste a screenshot</div>
              <div className="text-xs text-slate-500">Win+Shift+S on the table, then click here</div>
            </button>
            <label className="cursor-pointer space-y-1 rounded-xl bg-white p-4 shadow-sm transition hover:ring-2 hover:ring-brand-300">
              <div className="text-2xl">📂</div>
              <div className="text-sm font-semibold text-slate-800">Drop or choose a file</div>
              <div className="text-xs text-slate-500">Excel · CSV · PDF · photo</div>
              <input type="file" className="hidden" accept=".xlsx,.xlsm,.csv,.txt,.eml,image/*,application/pdf" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          </div>
        )}
        {busy && (
          <div className="flex items-center gap-3 rounded-2xl bg-brand-50 px-4 py-4 text-sm text-brand-800">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand-300 border-t-brand-700" />
            <span className="font-medium">{busy}…</span>
            {secs > 0 && <span className="tabular-nums text-brand-600">{secs} s</span>}
            {busy.includes("AI") && <span className="text-xs text-brand-600">usually 20–60 s; pasting the mail text is instant</span>}
          </div>
        )}
        <textarea
          className={`input w-full font-mono text-xs ${text ? "h-40" : "h-16"}`}
          placeholder={text ? "" : "Click here and press Ctrl+V: the mail text, or a screenshot. The whole thread is fine: the latest table is read first."}
          value={text}
          onPaste={onPaste}
          onChange={(e) => {
            setText(e.target.value);
            if (!e.target.value) setFound(null);
          }}
        />
        {(text || found) && <div className="flex flex-wrap items-center gap-2">
          <label className="btn cursor-pointer">
            Upload file
            <input type="file" className="hidden" accept=".xlsx,.xlsm,.csv,.txt,.eml,image/*,application/pdf" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {drag && <span className="rounded-lg bg-brand-50 px-3 py-1.5 text-sm font-semibold text-brand-700">Drop the file or screenshot here</span>}
          {hasAi && <button type="button" className="btn" disabled={!!busy} title="Win+Shift+S, select the schedule table, then click here (or Ctrl+V in the box)" onClick={fromClipboard}>📋 Paste screenshot</button>}
          <span className="text-xs text-slate-500">or drag and drop it here · Excel · CSV · text · {hasAi ? "screenshot / photo / PDF (read by AI)" : "screenshots need the AI key"}</span>
          <button className="ml-auto text-xs text-slate-500 hover:underline" onClick={() => { setText(""); setFound(null); setErr(""); setPick({}); setTrialRows(null); setOpen({}); }}>Clear</button>
        </div>}
        {err && <p className="text-sm text-red-600">{err}</p>}
        {!trial && text.trim() && !busy && !t && !err && <p className="text-sm text-amber-700">No schedule table found yet. It needs a part-number column (Part No / Item Code) and month columns (Dec&apos;26, Jan-27…).</p>}
        {tables.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-slate-500">Tables found:</span>
            {tables.map((x, i) => (
              <button key={i} onClick={() => { setTi(i); setPick({}); }} className={`chip border ${i === ti ? "border-brand-700 bg-brand-800 text-white" : "border-slate-200 bg-white text-slate-600"}`}>
                {x.name}: {x.t.rows.length} parts, {ymLabel(x.t.months[0])}–{ymLabel(x.t.months[x.t.months.length - 1])}
              </button>
            ))}
            <span className="text-xs text-slate-400">The first one is the latest mail.</span>
          </div>
        )}
        {trial && (
          <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50/50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-amber-900">New parts (development) {trialList.length > 0 && <span className="font-normal text-amber-700">({trialList.length})</span>}</div>
              <span className="text-xs text-amber-800/80">{parsed ? "Filled from the mail. Fix anything here." : "No table read from the mail: type the parts."}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-[11px] uppercase tracking-wide text-amber-800/70">
                  <tr><th className="p-1">Customer part no. *</th><th className="p-1">Description</th><th className="p-1">Qty *</th><th className="p-1">Needed by *</th><th /></tr>
                </thead>
                <tbody>
                  {trialList.map((r, i) => (
                    <tr key={i}>
                      <td className="p-1"><input className="input w-44 py-1.5 font-mono text-xs" value={r.part} onChange={(e) => setTrial(i, { part: e.target.value })} /></td>
                      <td className="p-1"><input className="input w-full min-w-56 py-1.5 text-xs" value={r.desc} onChange={(e) => setTrial(i, { desc: e.target.value })} /></td>
                      <td className="p-1"><input className="input w-24 py-1.5 text-right text-xs" inputMode="numeric" value={r.qty} onChange={(e) => setTrial(i, { qty: e.target.value.replace(/[^\d]/g, "") })} /></td>
                      <td className="p-1"><input type="month" className="input py-1.5 text-xs" value={r.month} onChange={(e) => setTrial(i, { month: e.target.value })} /></td>
                      <td className="p-1 text-right"><button className="text-xs text-red-600 hover:underline" onClick={() => setTrialRows(trialList.filter((_, k) => k !== i))}>Remove</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button className="btn py-1.5 text-xs" onClick={() => setTrialRows([...trialList, { part: "", desc: "", qty: "", month: ymIso(ymOf(today())).slice(0, 7) }])}>+ Add part</button>
          </div>
        )}
        {step1 && !trial && <button type="button" className="btn-primary" onClick={() => { setOpen({ ...open, 1: false }); }}>Done: {t!.rows.length} part{t!.rows.length > 1 ? "s" : ""} read →</button>}
        {(meta.subject || meta.domains.length > 0) && (
          <p className="text-xs text-slate-500">
            {meta.subject && <>Subject: <b className="text-slate-700">{meta.subject}</b> · </>}
            {meta.domains[0] && <>From: <b className="text-slate-700">{meta.domains[0]}</b> · </>}
            {meta.sent && <>Sent: {meta.sent}</>}
          </p>
        )}
      </Step>
      </div>

      {t && (
        <Step n={2} title={`Parts read: ${t.rows.length}${trial ? " (development)" : ""}`}>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="chip bg-slate-100 text-slate-700">{t.rows.length} parts</span>
            {!cid && <span className="text-xs text-slate-500">Choose the customer (step 3) to link them to our FGs</span>}
            {cid && <span className="chip bg-brand-50 text-brand-700">{rowInfo.filter((x) => x.state === "linked").length} linked</span>}
            {cid && rowInfo.some((x) => x.state === "check") && <span className="chip bg-amber-50 text-amber-700">{rowInfo.filter((x) => x.state === "check").length} suggested — check</span>}
            {cid && newParts > 0 && <span className="chip bg-rose-50 text-rose-700">{newParts} new part{newParts > 1 ? "s" : ""} — not in system</span>}
            <label className="ml-auto flex items-center gap-2 text-xs text-slate-500">
              Received on
              <input type="date" className="input py-1" value={received || meta.sent || today()} onChange={(e) => setReceived(e.target.value)} />
            </label>
          </div>
          {t.warnings.map((w, i) => (
            <p key={i} className="text-xs text-amber-700">⚠ {w}</p>
          ))}
          <div className="max-h-[60vh] overflow-auto rounded-xl border border-slate-200">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="p-2">Their part no.</th>
                  {plants.length > 1 && <th className="p-2">Plant</th>}
                  <th className="p-2">Our FG</th>
                  {t.months.map((m, j) => (
                    <th key={m} className="whitespace-nowrap p-2 text-right">
                      {ymLabel(m)}
                      <div className="font-normal text-[10px] text-slate-400">{trial ? "needed by" : j === 0 ? "firm" : "tentative"}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rowInfo.map(({ r, chosen, state }, i) => (
                  <tr key={i} className={`border-t border-slate-100 align-top ${cid && state === "new" ? "bg-rose-50/50" : ""}`}>
                    <td className="p-2">
                      <div className="font-mono text-xs font-medium">{r.part}</div>
                      <div className="max-w-56 text-xs text-slate-500">{r.desc}</div>
                    </td>
                    {plants.length > 1 && <td className="p-2 text-xs">{r.plant}</td>}
                    <td className="p-2">
                      {!cid ? <span className="text-xs text-slate-400">choose the customer to link</span> : <>
                      <select className="input w-60 py-1 text-xs" value={chosen} onChange={(e) => setPick({ ...pick, [i]: e.target.value })}>
                        <option value="">— New part, not in system —</option>
                        {data.products.map((p) => (
                          <option key={p.id} value={p.id}>{p.code} · {p.name}</option>
                        ))}
                      </select>
                      <div className="mt-1">
                        {state === "linked" && <span className="chip bg-brand-50 text-brand-700">✓ linked</span>}
                        {state === "check" && <span className="chip bg-amber-50 text-amber-700">suggested: {fg.get(chosen)?.customer ?? ""} — check</span>}
                        {state === "new" && <span className="chip bg-rose-100 text-rose-700">NEW — tell R&amp;D to create</span>}
                      </div>
                      </>}
                    </td>
                    {t.months.map((m, j) => {
                      const q = r.qty[j];
                      const before = now.get(locFor(r.plant) + "|" + partKey(r.part) + "|" + ymIso(m));
                      const d = !trial && q != null && before != null ? q - before : 0;
                      return (
                        <td key={m} className={`p-2 text-right tabular-nums ${j === 0 ? "font-semibold" : ""}`}>
                          {r.cutoff[j] ? <span className="chip bg-slate-100 text-slate-600">Cutoff</span> : q == null ? <span className="text-slate-300">–</span> : fmt(q)}
                          {d !== 0 && <div className={`text-[10px] ${d > 0 ? "text-brand-700" : "text-rose-600"}`}>{d > 0 ? "+" : ""}{fmt(d)} vs last</div>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Step>
      )}

      {step1 && (
        <Step n={3} title="Customer (who gives the PO)" done={step2}
          summary={fold(3, step2) && <><b className="font-medium text-slate-800">{cust?.name}</b>{autoCust && !custId && <span className="text-brand-700"> · recognised from the mail</span>}</>}
          onOpen={reopen(3)}>
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
            {(["existing", "new"] as const).map((m) => (
              <button key={m} onClick={() => setMode(m)} className={`rounded-lg px-4 py-1.5 text-sm ${mode === m ? "bg-white font-medium shadow-sm" : "text-slate-500"}`}>
                {m === "existing" ? "Existing customer" : "New customer"}
              </button>
            ))}
          </div>
          {mode === "existing" ? (
            <div className="flex flex-wrap items-center gap-3">
              <select className="input min-w-64" value={cid} onChange={(e) => { setCustId(e.target.value); setPlantLoc({}); setPick({}); setOpen({ ...open, 3: false }); }}>
                <option value="">Choose customer…</option>
                {data.customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              {autoCust && !custId && <span className="chip bg-brand-50 text-brand-700">Recognised from {meta.domains.find((d) => autoCust.mail_domains?.toLowerCase().includes(d))}</span>}
              <Link href="/customers" className="text-xs text-brand-700 hover:underline">Manage customers</Link>
              {step2 && open[3] && <button type="button" className="btn-primary" onClick={() => setOpen({ ...open, 3: false })}>Done →</button>}
            </div>
          ) : (
            <div className="flex flex-wrap items-end gap-3">
              <label className="space-y-1 text-xs font-medium text-slate-600">
                Customer name
                <input className="input w-64" placeholder="e.g. Mahindra & Mahindra" value={newCust.name} onChange={(e) => setNewCust({ ...newCust, name: e.target.value })} />
              </label>
              <label className="space-y-1 text-xs font-medium text-slate-600">
                Their mail domain
                <input className="input w-56" placeholder={meta.domains[0] ?? "mahindra.com"} value={newCust.domains} onChange={(e) => setNewCust({ ...newCust, domains: e.target.value })} />
              </label>
              <button className="btn-primary" disabled={pending || !newCust.name.trim()} onClick={createCustomer}>Save customer</button>
            </div>
          )}
        </Step>
      )}

      {step1 && step2 && (
        <Step n={4} title="Delivery location and dispatch to" done={step3}
          summary={fold(4, step3) && plants.map((p) => { const l = locs.find((x) => x.id === locFor(p)); const sh = shipFor(p); return l ? `${locationName(l)} → ${sh === "__self" ? cust?.name + " itself" : data.shipTos.find((x) => x.id === sh)?.company ?? ""}` : ""; }).filter(Boolean).join(" · ")}
          onOpen={reopen(4)}>
          {plants.map((p) => {
            const id = locFor(p);
            const l = locs.find((x) => x.id === id);
            return (
              <div key={p} className="grid gap-3 rounded-2xl border border-slate-200 p-3 md:grid-cols-[minmax(0,320px)_1fr]">
                <div className="space-y-1">
                  {p && <div className="text-xs text-slate-500">Plant in the file: <b className="text-slate-800">{p}</b></div>}
                  <select className="input w-full" value={newLoc && plantLoc[p] === "__new" ? "__new" : id} onChange={(e) => { setPlantLoc({ ...plantLoc, [p]: e.target.value }); setShipPick(Object.fromEntries(Object.entries(shipPick).filter(([k]) => k !== p))); setNewLoc(e.target.value === "__new" ? { ...blankLoc(), plant: p } : null); }}>
                    <option value="">Choose saved location…</option>
                    {locs.map((x) => (
                      <option key={x.id} value={x.id}>{locationName(x)}{partiesOf(x.id).length ? ` → ${partiesOf(x.id).map((s) => s.company).join(", ")}` : ""}</option>
                    ))}
                    <option value="__new">+ Add a new location…</option>
                  </select>
                </div>
                {l ? <LocationCard l={l} customer={cust?.name} /> : !(newLoc && plantLoc[p] === "__new") && <p className="text-sm text-amber-700">Choose where this is delivered.</p>}
                {l && (
                  <div className="grid gap-3 rounded-xl border border-violet-200 bg-violet-50/40 p-3 md:col-span-2 md:grid-cols-[minmax(0,320px)_1fr]">
                    <label className="space-y-1 text-xs font-semibold uppercase tracking-wide text-violet-800">
                      Dispatch to
                      <select className="input w-full text-sm font-normal normal-case tracking-normal" value={shipFor(p) ?? ""} onChange={(e) => setShipPick({ ...shipPick, [p]: e.target.value })}>
                        {shipFor(p) === undefined && <option value="">Choose company…</option>}
                        <option value="__self">{cust?.name} itself (plant address)</option>
                        {partiesOf(l.id).map((s) => <option key={s.id} value={s.id}>{s.company}</option>)}
                        <option value="__new">+ Add a dispatch company…</option>
                      </select>
                    </label>
                    {shipFor(p) === "__new" ? (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input className="input" placeholder="Company name *" value={newShip.company} onChange={(e) => setNewShip({ ...newShip, company: e.target.value })} />
                        <input className="input" placeholder="GSTIN" value={newShip.gstin} onChange={(e) => setNewShip({ ...newShip, gstin: e.target.value.toUpperCase() })} />
                        <textarea className="input sm:col-span-2" rows={2} placeholder="Dispatch address" value={newShip.address} onChange={(e) => setNewShip({ ...newShip, address: e.target.value })} />
                        <button className="btn-primary sm:col-span-2 sm:justify-self-start" disabled={pending || !newShip.company.trim()} onClick={() => createShip(p)}>Save dispatch company</button>
                      </div>
                    ) : shipFor(p) === "__self" ? (
                      <p className="self-center text-sm text-slate-600">Goods go to <b>{cust?.name}</b> at the plant address shown above.</p>
                    ) : shipFor(p) ? (
                      <div className="rounded-xl border border-violet-200 bg-white p-3">
                        <ShipCard s={data.shipTos.find((s) => s.id === shipFor(p))!} />
                        <div className="mt-1 text-xs text-slate-500">Billed to {cust?.name}</div>
                      </div>
                    ) : (
                      <p className="self-center text-sm text-amber-700">This plant has {partiesOf(l.id).length} dispatch companies: choose where these goods go.</p>
                    )}
                  </div>
                )}
                {newLoc && plantLoc[p] === "__new" && (
                  <div className="space-y-3 md:col-span-2">
                    <LocationForm value={newLoc} onChange={setNewLoc} />
                    <button className="btn-primary" disabled={pending || !newLoc.city.trim()} onClick={() => createLocation(p)}>Save location</button>
                  </div>
                )}
              </div>
            );
          })}
          {step3 && open[4] && <button type="button" className="btn-primary" onClick={() => setOpen({ ...open, 4: false })}>Done →</button>}
          {!locs.length && !newLoc && (
            <button className="btn" onClick={() => { setPlantLoc({ ...plantLoc, [plants[0]]: "__new" }); setNewLoc({ ...blankLoc(), plant: plants[0] }); }}>+ Add first location for {cust?.name}</button>
          )}
        </Step>
      )}


      {/* always on screen: what to do next, and Confirm when everything is set */}
      <div className="sticky bottom-3 z-30 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 shadow-xl backdrop-blur">
        {nextStep < 5 ? (
          <>
            <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-800 text-sm font-semibold text-white">{nextStep}</span>
            <span className="text-sm text-slate-700">
              {busy ? "Reading… wait a moment" : nextStep === 1 ? "Start: paste the mail, paste a screenshot, or drop a file anywhere in step 1" : nextStep === 3 ? `${t!.rows.length} parts read. Next: choose the customer` : "Next: choose where it is delivered (and dispatch to)"}
            </span>
            {nextStep > 1 && <button type="button" className="ml-auto text-sm font-medium text-brand-700 hover:underline" onClick={() => document.getElementById(`step-${nextStep}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}>Go to step {nextStep} ↓</button>}
          </>
        ) : (
          <>
            <span className="chip bg-slate-100 text-slate-700">{t!.rows.length} parts</span>
            {linkedN > 0 && <span className="chip bg-brand-50 text-brand-700">{linkedN} linked</span>}
            {newParts > 0 && <span className="chip bg-rose-50 text-rose-700">{newParts} new</span>}
            <span className="text-sm text-slate-600">{cust?.name} → goes to <b className="text-slate-900">{goesTo}</b></span>
            {msg && <span className="text-sm text-red-600">{msg}</span>}
            <span className="ml-auto flex items-center gap-3">
              <span className="hidden text-xs text-slate-400 lg:inline">Ctrl+Enter</span>
              <button className={"whitespace-nowrap " + (trial ? "btn-primary bg-amber-600 hover:bg-amber-700" : "btn-primary")} disabled={!ready} onClick={confirmSave}>
                {pending ? "Saving…" : trial ? "Confirm and send to R&D →" : "Confirm and save →"}
              </button>
            </span>
          </>
        )}
      </div>
    </div>
  );
}
