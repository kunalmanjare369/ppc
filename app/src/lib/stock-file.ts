// Reads an ERP stock report (Tally / SAP / any Excel or CSV) into per-part stock.
// Pure: the caller turns the file into a 2-D array of cells first.
import { PART_STOCK_FIELDS, type PartStockField } from "./engine.ts";

export type Cell = string | number | Date | null;
export type Target = "code" | PartStockField;
export type Mapping = Partial<Record<Target, number>>; // target -> column index

// Header keywords, most specific first: a column is claimed by the first target whose pattern matches.
const GUESS: [Target, RegExp][] = [
  ["code", /^(part|item|material|mat|stock\s*item|product)\s*(no|code|number|id|#)?\.?$|^(code|sku|item|material|part\s*no\.?)$/i],
  ["balance_prod", /bal(ance)?\.?\s*prod/i],
  ["balance_mrp", /open\s*po|pending\s*po|po\s*bal|bal(ance)?\.?\s*mrp|on\s*order/i],
  ["grn_pending", /grn/i],
  ["git", /\bgit\b|in\s*transit|transit/i],
  ["quality", /quality|\bqc\b|\bqi\b|inspection|under\s*insp/i],
  ["npd", /\bnpd\b/i],
  ["rw", /\br\s*\/?\s*w\b|rework/i],
  ["line_stock", /\bline\b|\bwip\b|shop\s*floor|production\s*floor/i],
  ["store", /store|unrestricted|closing\s*(stock|qty|balance)?|on\s*hand|available|stock\s*qty|^qty$|^quantity$|^stock$|balance\s*qty/i],
];

export const normCode = (s: unknown) => String(s ?? "").toUpperCase().replace(/\s+/g, "");
const text = (c: Cell) => (c == null ? "" : String(c).replace(/ /g, " ").trim());
const num = (c: Cell) => {
  if (typeof c === "number") return c;
  const x = Number(text(c).replace(/,/g, "").replace(/^\((.*)\)$/, "-$1")); // "(12)" = -12
  return Number.isFinite(x) ? x : 0;
};

export function guessMapping(header: Cell[]): Mapping {
  const m: Mapping = {};
  header.forEach((h, i) => {
    const t = text(h);
    if (!t) return;
    const hit = GUESS.find(([k, re]) => m[k] == null && re.test(t));
    if (hit) m[hit[0]] = i;
  });
  return m;
}

/** First row (of the top 30) that has a part-code column and at least one stock column. */
export function findHeader(rows: Cell[][]): number {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const m = guessMapping(rows[i]);
    if (m.code != null && Object.keys(m).length > 1) return i;
  }
  return 0;
}

/** Sums every mapped column per part code (ERP reports often split one part over several batches/locations). */
export function readStock(rows: Cell[][], headerRow: number, m: Mapping) {
  const byCode = new Map<string, Partial<Record<PartStockField, number>>>();
  const fields = PART_STOCK_FIELDS.map(([k]) => k).filter((k) => m[k] != null);
  for (const r of rows.slice(headerRow + 1)) {
    const code = normCode(m.code == null ? "" : r[m.code]);
    if (!code) continue;
    const acc = byCode.get(code) ?? {};
    for (const f of fields) acc[f] = (acc[f] ?? 0) + num(r[m[f]!] ?? null);
    byCode.set(code, acc);
  }
  return { byCode, fields };
}

/** Minimal CSV reader (quoted fields, "" escapes, comma/semicolon/tab). */
export function parseCsv(s: string): Cell[][] {
  const sep = [",", ";", "\t"].sort((a, b) => s.split("\n")[0].split(b).length - s.split("\n")[0].split(a).length)[0];
  const out: Cell[][] = [];
  let row: Cell[] = [], f = "", q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') {
        f += '"';
        i++;
      } else if (c === '"') q = false;
      else f += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(f);
      f = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(f);
      out.push(row);
      row = [];
      f = "";
    } else f += c;
  }
  if (f || row.length) {
    row.push(f);
    out.push(row);
  }
  return out;
}
