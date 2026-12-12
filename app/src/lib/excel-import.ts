// Reads the planner's existing Excel workbooks so nothing has to be retyped:
//  1. "Production Quantity & Manpower Calculation ..." -> FG master, sales plan,
//     FG stock, assembly lines, shifts, manpower standards, cycle times
//  2. "MY-22" (BOM + MRP) -> BOM, child parts, suppliers, rates, child part stock
// Columns are found by their header labels, so moved columns still import.
import ExcelJS from "exceljs";
import type { SupabaseClient } from "@supabase/supabase-js";

type Cell = ExcelJS.Cell;
type V = string | number | Date | null;

function val(c: Cell): V {
  const v = c.value as unknown;
  if (v == null) return null;
  if (v instanceof Date || typeof v === "number" || typeof v === "string") return v;
  if (typeof v === "boolean") return Number(v);
  const o = v as { result?: unknown; richText?: { text: string }[]; error?: string; text?: string };
  if (o.richText) return o.richText.map((t) => t.text).join("");
  if ("result" in o) {
    const r = o.result as unknown;
    if (r instanceof Date || typeof r === "number" || typeof r === "string") return r;
    return null;
  }
  if (o.text) return o.text;
  return null;
}
/** Whole worksheet as a 2-D array of plain values (used by the stock upload). */
export function sheetToRows(ws: ExcelJS.Worksheet): V[][] {
  const out: V[][] = [];
  ws.eachRow({ includeEmpty: true }, (row, r) => {
    const cells: V[] = [];
    row.eachCell({ includeEmpty: true }, (c, i) => (cells[i - 1] = val(c)));
    out[r - 1] = cells;
  });
  return Array.from(out, (r) => r ?? []);
}
const str = (c: Cell) => {
  const v = val(c);
  return v == null ? "" : String(v).replace(/ /g, " ").trim();
};
const num = (c: Cell) => {
  const v = val(c);
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? x : 0;
};
const formula = (c: Cell) => {
  const v = c.value as { formula?: string; sharedFormula?: string } | null;
  return (v && typeof v === "object" && (v.formula || "")) || "";
};
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const firstOfMonth = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;

function findCol(ws: ExcelJS.Worksheet, row: number, label: string, from = 1): number {
  for (let c = from; c <= ws.columnCount; c++) if (norm(str(ws.getCell(row, c))) === norm(label)) return c;
  return 0;
}

export type ParsedImport = {
  startMonth: string | null;
  workingDays: number[];
  lines: { name: string; per_shift_capacity: number; man_per_shift: number; cycle_time_sec: number | null; sort: number; shifts: number[] }[];
  products: { code: string; name: string; customer: string | null; line: string | null; safety_days: number; sort: number; sales: number[]; fg_stock: number; wip: number; line_stock: number }[];
  parts: { code: string; name: string; supplier: string | null; unit_rate: number; pack_std: number; safety_days_first: number; safety_days: number; stock: Record<string, number>; additional_purchase: number; tentative: number[] }[];
  bom: { fg: string; fgName: string; part: string; partName: string; qty: number }[];
  availableManpower: number;
  absenteeismMen: number;
  warnings: string[];
};

const MONTHS = 6;

export async function parseWorkbooks(files: ArrayBuffer[]): Promise<ParsedImport> {
  const out: ParsedImport = { startMonth: null, workingDays: [], lines: [], products: [], parts: [], bom: [], availableManpower: 0, absenteeismMen: 0, warnings: [] };
  const books: ExcelJS.Workbook[] = [];
  for (const buf of files) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    books.push(wb);
  }
  // The workbook with "Shift Calculation" is the master sales plan; read it first.
  books.sort((a, b) => Number(!!b.getWorksheet("Shift Calculation")) - Number(!!a.getWorksheet("Shift Calculation")));
  for (const wb of books) {
    const byName = (...names: string[]) => wb.worksheets.find((w) => names.some((n) => norm(w.name) === norm(n)));
    const sales = byName("Prod. Quantity Calculation", "Sales Plan & Prod. Qty.");
    const bomWs = byName("BOM Comparison");
    const mrpWs = byName("MRP");
    if (sales && !out.products.length) parseSales(wb, sales, out);
    if (bomWs) parseBom(bomWs, out);
    if (mrpWs) parseMrp(mrpWs, out);
    if (!sales && !bomWs && !mrpWs) out.warnings.push("A file had none of the expected sheets (Prod. Quantity Calculation / BOM Comparison / MRP).");
  }
  return out;
}

function parseSales(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, out: ParsedImport) {
  let hdr = 0;
  for (let r = 1; r <= 15 && !hdr; r++) if (norm(str(ws.getCell(r, 2))) === "cust") hdr = r;
  if (!hdr) return void out.warnings.push(`Sheet "${ws.name}": header row with "Cust" not found.`);
  const cCode = findCol(ws, hdr, "Part code") || 3;
  const cDesc = findCol(ws, hdr, "Part Description") || 4;
  const cFg = findCol(ws, hdr, "FG Stock");
  const cSafety = findCol(ws, hdr, "Safety Days");
  const first = ws.getCell(hdr, 5).value;
  const d = val(ws.getCell(hdr, 5));
  if (d instanceof Date) out.startMonth = firstOfMonth(d);
  else if (first) out.warnings.push("Could not read the first month date; set it on the plan.");
  out.workingDays = Array.from({ length: MONTHS }, (_, i) => num(ws.getCell(hdr - 2, 5 + i)) || 26);

  const rowToCode = new Map<number, string>();
  const seen = new Set<string>();
  let lastCustomer: string | null = null;
  for (let r = hdr + 1; r <= ws.rowCount; r++) {
    const name = str(ws.getCell(r, cDesc));
    let code = str(ws.getCell(r, cCode));
    if (!name && !code) continue;
    if (/^sum\(/i.test(formula(ws.getCell(r, 5)))) break;
    if (!code) {
      code = "NOCODE-" + name.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30);
      out.warnings.push(`Row ${r} "${name}" has no part code; imported as ${code}. Rename it in Products.`);
    }
    let unique = code;
    for (let k = 2; seen.has(unique); k++) unique = `${code}-${k}`;
    seen.add(unique);
    const customer: string | null = str(ws.getCell(r, 2)) || lastCustomer;
    lastCustomer = customer;
    rowToCode.set(r, unique);
    out.products.push({
      code: unique,
      name: name || code,
      customer,
      line: null,
      safety_days: cSafety ? num(ws.getCell(r, cSafety)) || 10 : 10,
      sort: out.products.length,
      sales: Array.from({ length: MONTHS }, (_, i) => num(ws.getCell(r, 5 + i))),
      fg_stock: cFg ? num(ws.getCell(r, cFg)) : 0,
      wip: cFg ? num(ws.getCell(r, cFg + 1)) : 0,
      line_stock: cFg ? num(ws.getCell(r, cFg + 2)) : 0,
    });
  }

  // Assembly lines: which FG rows each line's formula adds up
  const shiftWs = wb.worksheets.find((w) => norm(w.name) === norm("Shift Calculation"));
  if (shiftWs) {
    const byCode = new Map(out.products.map((p) => [p.code, p]));
    for (let r = 7; r <= shiftWs.rowCount; r++) {
      const name = str(shiftWs.getCell(r, 2));
      if (!name) continue;
      const f = formula(shiftWs.getCell(r, 4));
      for (const m of f.matchAll(/!\$?[A-Z]{1,3}\$?(\d+)/g)) {
        const p = byCode.get(rowToCode.get(Number(m[1])) ?? "");
        if (!p) continue;
        // The workbook counts some FGs on two lines (VECV and HVAC also sit in the SVL sum).
        // Keep the first line, unless a later line is named after the FG's customer.
        const own = (l: string) => !!p.customer && (norm(p.customer).includes(norm(l)) || norm(l).includes(norm(p.customer)));
        if (!p.line || (!own(p.line) && own(name))) p.line = name;
      }
      out.lines.push({
        name,
        per_shift_capacity: num(shiftWs.getCell(r, 11)),
        man_per_shift: 0,
        cycle_time_sec: null,
        sort: out.lines.length,
        shifts: Array.from({ length: MONTHS }, (_, i) => num(shiftWs.getCell(r, 12 + i))),
      });
    }
  }
  const mpWs = wb.worksheets.find((w) => norm(w.name) === norm("Manpower Calculation"));
  if (mpWs) {
    for (let r = 4; r <= mpWs.rowCount; r++) {
      const name = str(mpWs.getCell(r, 3));
      const label = str(mpWs.getCell(r, 2));
      if (/current mp available/i.test(label)) out.availableManpower = num(mpWs.getCell(r, 6));
      if (!name) continue;
      if (/absent/i.test(name)) {
        out.absenteeismMen = num(mpWs.getCell(r, 4)) * (num(mpWs.getCell(r, 6)) || 1);
        continue;
      }
      const line = out.lines.find((l) => norm(l.name) === norm(name)) ?? out.lines.find((l) => norm(name).startsWith(norm(l.name)));
      if (line) {
        line.man_per_shift = num(mpWs.getCell(r, 4));
        // e.g. Pad Printing: no FGs, shifts typed only on the manpower sheet
        if (line.shifts.every((s) => !s)) line.shifts = Array.from({ length: MONTHS }, (_, i) => num(mpWs.getCell(r, 6 + i)));
      }
      else out.lines.push({ name, per_shift_capacity: 0, man_per_shift: num(mpWs.getCell(r, 4)), cycle_time_sec: null, sort: out.lines.length, shifts: Array.from({ length: MONTHS }, (_, i) => num(mpWs.getCell(r, 6 + i))) });
    }
  }
  const ctWs = wb.worksheets.find((w) => norm(w.name) === "sheet1");
  if (ctWs)
    for (let r = 3; r <= ctWs.rowCount; r++) {
      const line = out.lines.find((l) => norm(l.name) === norm(str(ctWs.getCell(r, 3))));
      if (line && num(ctWs.getCell(r, 4))) line.cycle_time_sec = num(ctWs.getCell(r, 4));
    }
}

function parseBom(ws: ExcelJS.Worksheet, out: ParsedImport) {
  let fg = "";
  let fgName = "";
  for (let r = 3; r <= ws.rowCount; r++) {
    const code = str(ws.getCell(r, 3));
    const e = val(ws.getCell(r, 5));
    if (typeof e === "string" && /bom qty/i.test(e)) {
      fg = code;
      fgName = str(ws.getCell(r, 4));
    } else if (fg && code && typeof e === "number" && e > 0) {
      const ex = out.bom.find((b) => b.fg === fg && b.part === code);
      if (ex) ex.qty += e;
      else out.bom.push({ fg, fgName, part: code, partName: str(ws.getCell(r, 4)), qty: e });
    }
  }
}

function parseMrp(ws: ExcelJS.Worksheet, out: ParsedImport) {
  let hdr = 0;
  for (let r = 1; r <= 15 && !hdr; r++) if (norm(str(ws.getCell(r, 3))) === "partcode") hdr = r;
  if (!hdr) return void out.warnings.push(`Sheet "${ws.name}": header row with "Part code" not found.`);
  const col = (label: string, fallback: number) => findCol(ws, hdr, label) || fallback;
  const cSafety = col("Safety Days", 13);
  const stockCols: [string, number][] = [
    ["store", col("Store", 34)],
    ["quality", col("Quality Stock", 35)],
    ["npd", col("NPD", 36)],
    ["rw", col("R/W", 37)],
    ["line_stock", col("Line Stock", 38)],
    ["grn_pending", col("Grn Pending", 39)],
    ["balance_mrp", col("Balance MRP", 40)],
    ["balance_prod", col("Balance Prod.", 41)],
  ];
  const cPack = col("Packing Std", 44);
  const cAdd = col("Additional Purch.", 46);
  const cSup = col("Supplier Name", 65);
  const cRate = col("Unit Rate", 76);
  let cTent = 0;
  for (let c = 1; c <= ws.columnCount && !cTent; c++) if (/tentative/i.test(str(ws.getCell(hdr - 1, c)))) cTent = c;
  if (!out.workingDays.length) out.workingDays = Array.from({ length: MONTHS }, (_, i) => num(ws.getCell(hdr - 2, 5 + i)) || 26);
  const d = val(ws.getCell(hdr, 5));
  if (!out.startMonth && d instanceof Date) out.startMonth = firstOfMonth(d);

  for (let r = hdr + 1; r <= ws.rowCount; r++) {
    const code = str(ws.getCell(r, 3));
    if (!code) continue;
    const stock: Record<string, number> = {};
    for (const [k, c] of stockCols) stock[k] = num(ws.getCell(r, c));
    out.parts.push({
      code,
      name: str(ws.getCell(r, 4)) || code,
      supplier: (() => {
        const s = str(ws.getCell(r, cSup));
        return s && s !== "0" ? s : null;
      })(),
      unit_rate: num(ws.getCell(r, cRate)),
      pack_std: num(ws.getCell(r, cPack)) || 1,
      safety_days_first: num(ws.getCell(r, cSafety)) || 15,
      safety_days: num(ws.getCell(r, cSafety + 2)) || 6,
      stock,
      additional_purchase: num(ws.getCell(r, cAdd)),
      tentative: cTent ? Array.from({ length: 5 }, (_, i) => num(ws.getCell(r, cTent + i))) : [],
    });
  }
}

/** Writes a parsed import: upserts masters, replaces BOMs of the imported FGs, creates a new plan. */
export async function saveImport(sb: SupabaseClient, p: ParsedImport, planName?: string) {
  const must = <T,>(r: { data: T; error: { message: string } | null }, what: string) => {
    if (r.error) throw new Error(`${what}: ${r.error.message}`);
    return r.data;
  };
  const report: string[] = [];

  let lineIds = new Map<string, string>();
  if (p.lines.length) {
    const rows = must(
      await sb.from("lines").upsert(p.lines.map((l) => ({ name: l.name, per_shift_capacity: l.per_shift_capacity, man_per_shift: l.man_per_shift, cycle_time_sec: l.cycle_time_sec, sort: l.sort })), { onConflict: "name" }).select("id,name"),
      "lines",
    ) as { id: string; name: string }[];
    lineIds = new Map(rows.map((r) => [r.name, r.id]));
    report.push(`${rows.length} assembly lines`);
  }

  // Products: from the sales plan (full), plus FGs that only appear in the BOM
  const prodRows = p.products.map((x) => ({ code: x.code, name: x.name, customer: x.customer, line_id: x.line ? lineIds.get(x.line) ?? null : null, safety_days: x.safety_days, sort: x.sort }));
  const known = new Set(prodRows.map((x) => x.code));
  const bomOnly = [...new Map(p.bom.filter((b) => !known.has(b.fg)).map((b) => [b.fg, { code: b.fg, name: b.fgName || b.fg }])).values()];
  if (prodRows.length) must(await sb.from("products").upsert(prodRows, { onConflict: "code" }), "products");
  if (bomOnly.length) must(await sb.from("products").upsert(bomOnly, { onConflict: "code", ignoreDuplicates: true }), "products (from BOM)");
  const allProducts = must(await sb.from("products").select("id,code"), "products") as { id: string; code: string }[];
  const prodId = new Map(allProducts.map((x) => [x.code, x.id]));
  report.push(`${prodRows.length + bomOnly.length} finished goods`);

  const partRows = p.parts.map((x) => ({ code: x.code, name: x.name, supplier: x.supplier, unit_rate: x.unit_rate, pack_std: x.pack_std, safety_days_first: x.safety_days_first, safety_days: x.safety_days }));
  const knownParts = new Set(partRows.map((x) => x.code));
  const bomParts = [...new Map(p.bom.filter((b) => !knownParts.has(b.part)).map((b) => [b.part, { code: b.part, name: b.partName || b.part }])).values()];
  for (let i = 0; i < partRows.length; i += 500) must(await sb.from("parts").upsert(partRows.slice(i, i + 500), { onConflict: "code" }), "parts");
  if (bomParts.length) must(await sb.from("parts").upsert(bomParts, { onConflict: "code", ignoreDuplicates: true }), "parts (from BOM)");
  const allParts = must(await sb.from("parts").select("id,code").limit(10000), "parts") as { id: string; code: string }[];
  const partId = new Map(allParts.map((x) => [x.code, x.id]));
  report.push(`${partRows.length + bomParts.length} child parts`);

  if (p.bom.length) {
    const fgIds = [...new Set(p.bom.map((b) => prodId.get(b.fg)!))];
    must(await sb.from("bom").delete().in("product_id", fgIds), "bom delete");
    const rows = p.bom.map((b) => ({ product_id: prodId.get(b.fg)!, part_id: partId.get(b.part)!, qty: b.qty }));
    for (let i = 0; i < rows.length; i += 500) must(await sb.from("bom").insert(rows.slice(i, i + 500)), "bom");
    must(await sb.rpc("snap_bom", { ids: fgIds }), "BOM revisions");
    report.push(`${rows.length} BOM lines for ${fgIds.length} FGs`);
  }

  if (!p.startMonth) throw new Error("Could not find the plan's first month in the files.");
  const label = new Date(p.startMonth + "T00:00:00Z").toLocaleString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }).replace(" ", "-");
  const plan = must(
    await sb
      .from("plans")
      .insert({ name: planName || `${label} Rev00 (imported)`, start_month: p.startMonth, working_days: p.workingDays, available_manpower: p.availableManpower, absenteeism_men: p.absenteeismMen })
      .select("id")
      .single(),
    "plan",
  ) as { id: string };

  if (p.products.length)
    must(
      await sb.from("plan_products").insert(
        p.products.map((x) => ({ plan_id: plan.id, product_id: prodId.get(x.code)!, sales: x.sales, safety_days: x.safety_days, fg_stock: x.fg_stock, wip: x.wip, line_stock: x.line_stock })),
      ),
      "sales plan",
    );
  const lineShifts = p.lines.filter((l) => lineIds.has(l.name) && l.shifts.some((s) => s > 0));
  if (lineShifts.length) must(await sb.from("plan_lines").insert(lineShifts.map((l) => ({ plan_id: plan.id, line_id: lineIds.get(l.name)!, shifts: l.shifts }))), "shifts");
  if (p.parts.length) {
    const rows = p.parts.map((x) => ({ plan_id: plan.id, part_id: partId.get(x.code)!, ...x.stock, additional_purchase: x.additional_purchase, tentative: x.tentative }));
    for (let i = 0; i < rows.length; i += 500) must(await sb.from("plan_parts").insert(rows.slice(i, i + 500)), "part stock");
  }
  report.push(`plan created with ${p.products.length} FG sales rows and ${p.parts.length} part stock rows`);
  return { planId: plan.id, report };
}
