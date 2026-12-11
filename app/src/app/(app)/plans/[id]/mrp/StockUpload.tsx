"use client";
import { useMemo, useState } from "react";
import { PART_STOCK_FIELDS, type Part, type PlanPart, type PartStockField } from "@/lib/engine";
import { findHeader, guessMapping, normCode, parseCsv, readStock, type Cell, type Mapping, type Target } from "@/lib/stock-file";
import { fmt } from "@/lib/format";

type Sheet = { name: string; rows: Cell[][] };
const TARGETS: (readonly [Target, string])[] = [["code", "Part code"], ...PART_STOCK_FIELDS];

async function readFile(f: File): Promise<Sheet[]> {
  if (/\.(csv|txt)$/i.test(f.name)) return [{ name: f.name, rows: parseCsv(await f.text()) }];
  const [{ default: ExcelJS }, { sheetToRows }] = await Promise.all([import("exceljs"), import("@/lib/excel-import")]);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await f.arrayBuffer());
  return wb.worksheets.map((ws) => ({ name: ws.name, rows: sheetToRows(ws) }));
}

/** ERP stock report -> opening-stock columns of the MRP grid. Nothing is saved until the planner presses Save. */
export function StockUpload({ parts, rows, onApply, onClose }: { parts: Part[]; rows: PlanPart[]; onApply: (c: Map<string, Partial<PlanPart>>, note: string) => void; onClose: () => void }) {
  const [sheets, setSheets] = useState<Sheet[] | null>(null);
  const [si, setSi] = useState(0);
  const [hr, setHr] = useState(0);
  const [map, setMap] = useState<Mapping>({});
  const [zero, setZero] = useState(true);
  const [err, setErr] = useState("");

  const pick = (all: Sheet[], i: number) => {
    const h = findHeader(all[i].rows);
    setSi(i);
    setHr(h);
    setMap(guessMapping(all[i].rows[h] ?? []));
  };
  const load = async (f: File | undefined) => {
    if (!f) return;
    setErr("");
    try {
      const all = await readFile(f);
      // start on the first sheet that looks like a stock report
      const i = Math.max(0, all.findIndex((s) => guessMapping(s.rows[findHeader(s.rows)] ?? []).code != null));
      setSheets(all);
      pick(all, i);
    } catch (e) {
      setErr(/\.xls$/i.test(f.name) ? "Old .xls format: open it in Excel and Save As .xlsx (or CSV), then upload again." : "Could not read the file: " + (e instanceof Error ? e.message : String(e)));
    }
  };

  const sheet = sheets?.[si];
  const header = sheet?.rows[hr] ?? [];
  const res = useMemo(() => (sheet && map.code != null ? readStock(sheet.rows, hr, map) : null), [sheet, hr, map]);
  const plan = useMemo(() => {
    if (!res) return null;
    const idByCode = new Map(parts.map((p) => [normCode(p.code), p.id]));
    const current = new Map(rows.map((r) => [r.part_id, r]));
    const changes = new Map<string, Partial<PlanPart>>();
    const unknown: string[] = [];
    let changed = 0;
    const put = (id: string, vals: Partial<Record<PartStockField, number>>) => {
      const cur = current.get(id);
      if (res.fields.some((f) => (cur?.[f] ?? 0) !== (vals[f] ?? 0))) changed++;
      changes.set(id, vals);
    };
    for (const [code, vals] of res.byCode) {
      const id = idByCode.get(code);
      if (id) put(id, vals);
      else unknown.push(code);
    }
    const missing = parts.filter((p) => !changes.has(p.id));
    if (zero) for (const p of missing) put(p.id, Object.fromEntries(res.fields.map((f) => [f, 0])));
    return { changes, unknown, missing: missing.length, matched: res.byCode.size - unknown.length, changed };
  }, [res, parts, rows, zero]);

  const label = (i: number) => {
    let col = "";
    for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) col = String.fromCharCode(65 + ((n - 1) % 26)) + col;
    return `${col}: ${String(header[i]).slice(0, 30)}`;
  };

  return (
    <div className="card mb-3 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Upload stock from ERP</h2>
        <button className="btn" onClick={onClose}>Close</button>
      </div>
      <p className="muted text-sm">
        Export the stock report from Tally / SAP / your ERP as Excel (.xlsx) or CSV. Columns are matched by their headings; rows with the same part code are added together (batches, bins, locations).
        The grid is filled in for you to check; nothing is saved until you press <b>Save changes</b>.
      </p>
      <input type="file" accept=".xlsx,.csv,.txt,.xls" onChange={(e) => load(e.target.files?.[0])} className="text-sm" />
      {err && <p className="text-sm text-red-700">{err}</p>}

      {sheet && (
        <>
          <div className="flex flex-wrap gap-4 text-sm">
            {sheets!.length > 1 && (
              <label>
                Sheet{" "}
                <select className="input" value={si} onChange={(e) => pick(sheets!, Number(e.target.value))}>
                  {sheets!.map((s, i) => (
                    <option key={i} value={i}>{s.name}</option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Heading row{" "}
              <input type="number" min={1} className="input w-20" value={hr + 1} onChange={(e) => { const h = Math.max(0, Number(e.target.value) - 1); setHr(h); setMap(guessMapping(sheet.rows[h] ?? [])); }} />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {TARGETS.map(([k, name]) => (
              <label key={k} className="text-sm">
                <span className={k === "code" ? "font-medium" : ""}>{name}</span>
                <select className="input mt-1 w-full" value={map[k] ?? ""} onChange={(e) => setMap({ ...map, [k]: e.target.value === "" ? undefined : Number(e.target.value) })}>
                  <option value="">{k === "code" ? "— choose —" : "— not in file (keep) —"}</option>
                  {header.map((h, i) => (h == null || h === "" ? null : <option key={i} value={i}>{label(i)}</option>))}
                </select>
              </label>
            ))}
          </div>

          {map.code == null ? (
            <p className="text-sm text-amber-700">Choose which column holds the part code.</p>
          ) : !res?.fields.length ? (
            <p className="text-sm text-amber-700">Choose at least one stock column.</p>
          ) : (
            plan && (
              <div className="space-y-2 text-sm">
                <p>
                  <b>{plan.matched}</b> parts found in the file · <b>{plan.changed}</b> will change ·{" "}
                  {plan.missing} parts not in the file
                </p>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={zero} onChange={(e) => setZero(e.target.checked)} />
                  Parts not in the file have no stock: set {res.fields.map((f) => PART_STOCK_FIELDS.find(([k]) => k === f)![1]).join(", ")} to 0 for them
                </label>
                {plan.unknown.length > 0 && (
                  <details>
                    <summary className="cursor-pointer text-amber-700">{plan.unknown.length} codes in the file are not in the part master (ignored)</summary>
                    <p className="mt-1 font-mono text-xs text-slate-600">{plan.unknown.slice(0, 200).join(", ")}{plan.unknown.length > 200 ? " …" : ""}</p>
                  </details>
                )}
                <button
                  className="btn-primary"
                  disabled={!plan.changes.size}
                  onClick={() => onApply(plan.changes, `Stock from file: ${fmt(plan.changed)} parts changed. Check the grid, then press Save changes.`)}
                >
                  Fill the grid
                </button>
              </div>
            )
          )}
        </>
      )}
    </div>
  );
}
