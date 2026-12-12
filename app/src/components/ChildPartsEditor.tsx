"use client";
// Child parts (BOM) of an FG: as many rows as needed, auto-fill from Child parts, paste rows from Excel, or drop an Excel / CSV / EBOM file.
import { useState } from "react";

export type ChildRow = { code: string; name: string; qty: string; unit: string; make: string };
export type PartLite = { code: string; name: string; supplier: string | null; uom: string };
export const blankChild = (): ChildRow => ({ code: "", name: "", qty: "1", unit: "Nos", make: "" });
/** Rows with a code, ready to save. */
export const childLines = (kids: ChildRow[]) =>
  kids.filter((k) => k.code.trim()).map((k) => ({ code: k.code.trim(), name: k.name.trim(), qty: Number(k.qty) || 0, unit: k.unit.trim() || "Nos", make: k.make.trim() }));

type Cell = string | number | null | undefined | Date | boolean;
const txt = (c: Cell) => String(c ?? "").trim().replace(/^'+/, "");
/** A dropped file → child rows: R&D's EBOM format first, else a sheet with headings (code, name, qty, unit, supplier), else columns in that order. */
async function fileRows(f: File): Promise<{ code: string; name: string; qty: string; unit?: string; make: string }[] | string> {
  let sheets: Cell[][][];
  if (/\.(xlsx|xlsm)$/i.test(f.name)) {
    const [{ default: ExcelJS }, { sheetToRows }] = await Promise.all([import("exceljs"), import("@/lib/excel-import")]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await f.arrayBuffer());
    sheets = wb.worksheets.map((ws) => sheetToRows(ws) as Cell[][]);
  } else if (/\.(csv|txt)$/i.test(f.name)) {
    const { parseCsv } = await import("@/lib/stock-file");
    sheets = [parseCsv(await f.text()) as Cell[][]];
  } else return "Drop the child parts as Excel (.xlsx) or CSV.";
  const { parseEbom, bomLines } = await import("@/lib/ebom");
  const e = sheets.map((g) => parseEbom(g as Parameters<typeof parseEbom>[0])).find(Boolean);
  if (e) return bomLines(e).lines.map((l) => ({ code: l.code, name: l.name, qty: String(l.qty), unit: l.unit, make: l.make }));
  for (const g of sheets) {
    const h = g.findIndex((r) => r.some((c) => /code|part\s*no|item/i.test(txt(c))) && r.some((c) => /qty|quantity|norm/i.test(txt(c))));
    const col = (re: RegExp) => (h < 0 ? -1 : g[h].findIndex((c) => re.test(txt(c))));
    const [ci, ni, qi, ui, mi] = h < 0 ? [0, 1, 2, -1, 3] : [col(/sap\s*code|child.*code|part\s*(no|code)|item\s*code|code/i), col(/name|desc/i), col(/qty|quantity|norm/i), col(/^(unit|uom)/i), col(/supplier|make|vendor/i)];
    const rows = g.slice(h + 1).map((r) => ({ code: txt(r[ci]), name: ni < 0 ? "" : txt(r[ni]), qty: qi < 0 ? "" : txt(r[qi]).replace(/,/g, ""), unit: ui < 0 ? undefined : txt(r[ui]) || undefined, make: mi < 0 ? "" : txt(r[mi]) }))
      .filter((r) => /^[A-Z0-9][A-Z0-9\-_./]{3,}$/i.test(r.code));
    if (rows.length) return rows;
  }
  return `No child part codes found in ${f.name}.`;
}

export function ChildPartsEditor({ kids, setKids, parts, title = "Child parts (BOM)" }: { kids: ChildRow[]; setKids: (k: ChildRow[]) => void; parts: PartLite[]; title?: string }) {
  const known = new Map(parts.map((p) => [p.code.toUpperCase(), p]));
  const [drag, setDrag] = useState(false);
  const [note, setNote] = useState("");
  const onDropFile = async (f: File) => {
    setNote("Reading " + f.name + "…");
    const r = await fileRows(f).catch((e) => "Could not read " + f.name + ": " + String(e));
    if (typeof r === "string") return setNote(r);
    const have = new Set(kids.filter((k) => k.code.trim()).map((k) => k.code.trim().toUpperCase()));
    const add = r.filter((x, i) => !have.has(x.code.toUpperCase()) && r.findIndex((y) => y.code.toUpperCase() === x.code.toUpperCase()) === i).map((x): ChildRow => {
      const p = known.get(x.code.toUpperCase());
      return { code: x.code, name: x.name || p?.name || "", qty: Number(x.qty) > 0 ? x.qty : "1", unit: x.unit || p?.uom || "Nos", make: x.make || p?.supplier || "" };
    });
    setKids([...kids.filter((k) => k.code.trim()), ...add, blankChild()]);
    setNote(`Added ${add.length} child part${add.length === 1 ? "" : "s"} from ${f.name}${r.length > add.length ? ` (${r.length - add.length} already in the list)` : ""}. Check the qty before saving.`);
  };
  const filled = kids.filter((k) => k.code.trim());
  // typing a known child code fills name, supplier and unit
  const setKid = (i: number, k: Partial<ChildRow>) =>
    setKids(kids.map((x, j) => {
      if (j !== i) return x;
      const n = { ...x, ...k };
      const p = k.code !== undefined ? known.get(k.code.trim().replace(/^'+/, "").toUpperCase()) : undefined;
      return p ? { ...n, name: n.name || p.name, make: n.make || (p.supplier ?? ""), unit: p.uom || n.unit } : n;
    }));
  // paste rows from Excel: code, name, qty, supplier
  const paste = (i: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text");
    if (!/[\t\n]/.test(text.trim())) return;
    e.preventDefault();
    const rows = text.trim().split(/\r?\n/).map((l) => l.split("\t").map((c) => c.trim().replace(/^'+/, "")));
    const add = rows.filter((r) => r[0]).map((r): ChildRow => {
      const p = known.get(r[0].toUpperCase());
      return { code: r[0], name: r[1] || p?.name || "", qty: r[2] && !isNaN(Number(r[2])) ? r[2] : "1", unit: p?.uom || "Nos", make: r[3] || p?.supplier || "" };
    });
    setKids([...kids.slice(0, i), ...add, ...kids.slice(i + 1)].filter((k, j, a) => k.code.trim() || j === a.length - 1));
  };
  return (
          <div
            className={"space-y-1.5 rounded-xl border p-3 transition " + (drag ? "border-violet-500 bg-violet-100 ring-2 ring-violet-400" : "border-violet-200 bg-violet-50/40")}
            onDragOver={(e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); e.stopPropagation(); setDrag(true); } }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false); }}
            onDrop={(e) => { setDrag(false); const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); e.stopPropagation(); onDropFile(f); } }}
          >
            {drag && <div className="rounded-lg bg-violet-600 px-3 py-2 text-center text-xs font-semibold text-white">Drop the Excel / CSV / EBOM here: its child parts are added</div>}
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-xs font-semibold text-slate-800">{title} <span className="font-normal text-slate-500">· {filled.length} added</span></div>
              <div className="text-[11px] text-slate-500">Tip: drag and drop an Excel / CSV / EBOM here, or paste rows from Excel into a code box (code, name, qty, supplier)</div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] text-xs">
                <thead className="text-left text-[10px] uppercase tracking-wide text-slate-400">
                  <tr><th className="w-6 py-1"></th><th className="py-1 pr-1">Child part code</th><th className="py-1 pr-1">Name</th><th className="w-16 py-1 pr-1">Qty / FG</th><th className="w-16 py-1 pr-1">Unit</th><th className="py-1 pr-1">Supplier</th><th className="w-6"></th></tr>
                </thead>
                <tbody>
                  {kids.map((k, i) => {
                    const isKnown = known.has(k.code.trim().replace(/^'+/, "").toUpperCase());
                    return (
                      <tr key={i}>
                        <td className="py-0.5 text-[10px] text-slate-400">{i + 1}</td>
                        <td className="py-0.5 pr-1">
                          <input className={`input w-full py-1 font-mono text-xs ${k.code.trim() ? (isKnown ? "ring-1 ring-brand-300" : "ring-1 ring-violet-300") : ""}`} list="part-list" placeholder="e.g. A72SW01588" value={k.code} onChange={(e) => setKid(i, { code: e.target.value })} onPaste={(e) => paste(i, e)} title={k.code.trim() ? (isKnown ? "In Child parts" : "New child part: will be added") : ""} />
                        </td>
                        <td className="py-0.5 pr-1"><input className="input w-full py-1 text-xs" value={k.name} onChange={(e) => setKid(i, { name: e.target.value })} /></td>
                        <td className="py-0.5 pr-1"><input className="input w-full py-1 text-right text-xs" inputMode="decimal" value={k.qty} onChange={(e) => setKid(i, { qty: e.target.value })} /></td>
                        <td className="py-0.5 pr-1"><input className="input w-full py-1 text-xs" value={k.unit} onChange={(e) => setKid(i, { unit: e.target.value })} /></td>
                        <td className="py-0.5 pr-1"><input className="input w-full py-1 text-xs" value={k.make} onChange={(e) => setKid(i, { make: e.target.value })} /></td>
                        <td className="py-0.5">
                          <button type="button" className="grid h-6 w-6 place-items-center rounded-full text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Remove row" onClick={() => setKids(kids.length > 1 ? kids.filter((_, j) => j !== i) : [blankChild()])}>✕</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <button type="button" className="btn border-dashed border-violet-300 px-3 py-1 text-xs text-violet-800" onClick={() => setKids([...kids, blankChild()])}>+ Add child part</button>
            {note && <div className="text-[11px] text-violet-800">{note}</div>}
            {filled.some((k) => !(Number(k.qty) > 0)) && <div className="text-[11px] text-amber-700">Rows with qty 0 or blank are skipped.</div>}
          </div>
  );
}
