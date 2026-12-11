// Reads a customer schedule from an e-mail body, a pasted table or an Excel sheet.
// Text arrives in two shapes:
//   - one row per line, cells separated by tabs (Excel, Word, most web mail)
//   - one cell per line (blank lines between), as Outlook often gives
// A grid (rows of cells) comes from Excel or from a table pasted as HTML.
// Only the first table with month columns is read: text parsing stops at "Thanks / Regards / From:".
import type { Product } from "./engine.ts";

const MON = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const MONTH_YEAR = new RegExp(`\\b${MON}\\b\\.?\\s*['’\`\\-/ ]?\\s*(\\d{4}|\\d{2})?(?!\\d)`, "i"); // Dec'26, Jan-27, December-2026, Mar
const YEAR_MONTH = new RegExp(`(?<!\\d)(\\d{4}|\\d{2})\\s*['’\\-/ ]\\s*${MON}\\b`, "i"); // 26-NOV, 2027-Jan
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const STOP_RE = /^(thanks|thank you|regards|best regards|warm regards|from:|sent:|-{3,}|_{3,})/i;
const ZERO_WORDS = /^(cut\s*-?\s*off|nil|na|n\/a|-+|–|0|stop|discontinued|no\s*req\.?|no\s*schedule)$/i;
const PART_HDR = /^(part|item|material|prat|cust(omer)?\.?\s*part|sap\s*part)/i; // "Prat Number" is a real typo in a mail
const HEAD_START = /^(part|item|material|prat|cust(omer)?\.?\s*part|sap\s*part|sr\b|s\.?\s*no)/i;
const QTY_HDR = /^(trial\s*)?(qty|quantity|req(uirement)?\.?\s*qty|nos\.?)\b/i; // trial mails: one quantity, no months
const TRAIL_HDR = /^(supplier|vendor|remarks?|uom|unit|plant|location)$/i;

export type ReqRow = { part: string; desc: string; plant: string; qty: (number | null)[]; cutoff: boolean[] };
/** months: month numbers (year * 12 + month 0-11), one per quantity column. */
export type ReqTable = { months: number[]; labels: string[]; rows: ReqRow[]; warnings: string[] };

const clean = (s: unknown) => String(s ?? "").replace(/[ ​]/g, " ").replace(/\s+/g, " ").trim();
const isQty = (s: string) => s === "" || ZERO_WORDS.test(s) || /^[\d,]+(\.\d+)?$/.test(s);
const qtyOf = (s: string): number | null => (s === "" ? null : ZERO_WORDS.test(s) ? 0 : Number(s.replace(/,/g, "")));
const looksLikePart = (s: string) => /[a-z]/i.test(s) && /\d/.test(s) && !/\s/.test(s) && s.length >= 4;
const isPartHeader = (c: string) => c.length <= 30 && PART_HDR.test(c) && !/desc|name/i.test(c);

function cellMonth(s: string): { mon: number; year: number | null } | null {
  if (!s || s.length > 40) return null;
  const toYear = (y: string) => Number(y.length === 2 ? "20" + y : y);
  const ym = s.match(YEAR_MONTH);
  if (ym) return { mon: MONTHS.indexOf(ym[2].slice(0, 3).toLowerCase()), year: toYear(ym[1]) };
  const m = s.match(MONTH_YEAR);
  return m ? { mon: MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()), year: m[2] ? toYear(m[2]) : null } : null;
}
const isMonthCell = (s: string) => cellMonth(s) != null;

export const ymOf = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;
export const ymIso = (v: number) => `${Math.floor(v / 12)}-${String((v % 12) + 1).padStart(2, "0")}-01`;
export const ymLabel = (v: number) => `${MONTHS[v % 12][0].toUpperCase()}${MONTHS[v % 12].slice(1)}-${String(Math.floor(v / 12)).slice(2)}`;

/** Month columns run in order: a label without a year (or with a wrong one, "Jan'26" after "Dec'26") takes the next fitting month. */
function resolveMonths(labels: string[], ref: number, warnings: string[]): number[] {
  let prev = -Infinity;
  return labels.map((label) => {
    const c = cellMonth(label)!;
    let v: number;
    if (c.year != null) v = c.year * 12 + c.mon;
    else {
      const from = prev > -Infinity ? prev + 1 : ref - 2; // first year-less month: 2 months back .. 9 ahead
      v = from + ((c.mon - (from % 12) + 12) % 12);
    }
    if (v <= prev) {
      while (v <= prev) v += 12;
      if (c.year != null) warnings.push(`"${label}" read as ${ymLabel(v)} (months must run in order).`);
    }
    prev = v;
    return v;
  });
}

/** Rows of cells -> the schedule. ref = month number used to place labels without a year. */
/** qtyOnly (trial mails): with no month columns, a single "Qty" column is read as the month ref. */
export function parseGrid(grid: unknown[][], ref: number, qtyOnly = false): ReqTable | null {
  const g = grid.map((r) => r.map(clean));
  for (let r = 0; r < g.length; r++) {
    const row = g[r];
    const pc = row.findIndex(isPartHeader);
    if (pc < 0) continue;
    // months on the heading row, or on the row above it (Excel: "December-2026" over Requirement | Commitment | ...)
    const mrow = row.some(isMonthCell) ? r : r > 0 && g[r - 1].some(isMonthCell) ? r - 1 : -1;
    const qc = qtyOnly && mrow < 0 ? row.findIndex((c, i) => i !== pc && QTY_HDR.test(c)) : -1;
    if (mrow < 0 && qc < 0) continue;
    const starts = qc >= 0 ? [qc] : g[mrow].map((c, i) => (isMonthCell(c) ? i : -1)).filter((i) => i >= 0);
    const cols = starts.map((c, j) => {
      if (qc >= 0 || mrow === r) return c;
      for (let i = c; i < (starts[j + 1] ?? row.length); i++) if (/req|sched|qty|demand|plan|forecast/i.test(row[i] ?? "")) return i;
      return c;
    });
    const labels = starts.map((c) => (qc >= 0 ? row : g[mrow])[c]);
    const warnings: string[] = [];
    const months = qc >= 0 ? [ref] : resolveMonths(labels, ref, warnings);
    const plants = row.map((c, i) => [c, i] as const).filter(([c]) => /plant|location|ship\s*to|deliver|consignee|destination/i.test(c));
    const plantCol = (plants.find(([c]) => /name/i.test(c)) ?? plants[0])?.[1] ?? -1;
    const descCol = [/desc/i, /name|project|model/i].map((re) => row.findIndex((c, i) => i !== pc && i !== plantCol && !/vendor|supplier/i.test(c) && re.test(c))).find((i) => i >= 0) ?? -1;

    const rows: ReqRow[] = [];
    for (let k = r + 1; k < g.length; k++) {
      const x = g[k];
      const filled = x.filter(Boolean);
      if (!filled.length) continue;
      if (STOP_RE.test(filled[0]) || x.some(isPartHeader) || (filled.length === 1 && !looksLikePart(filled[0]))) break;
      const part = x[pc] ?? "";
      if (!part || /total/i.test(part)) continue;
      const qty: (number | null)[] = [];
      const cutoff: boolean[] = [];
      cols.forEach((c, j) => {
        const v = x[c] ?? "";
        const ok = isQty(v);
        if (!ok) warnings.push(`${part}: "${v}" under ${labels[j]} is not a quantity, skipped.`);
        qty.push(ok ? qtyOf(v) : null);
        cutoff.push(ok && v !== "0" && ZERO_WORDS.test(v));
      });
      if (qty.every((q) => q == null) && !looksLikePart(part)) continue;
      rows.push({ part, desc: descCol >= 0 ? (x[descCol] ?? "") : "", plant: plantCol >= 0 ? (x[plantCol] ?? "") : "", qty, cutoff });
    }
    return { months, labels, rows, warnings };
  }
  return null;
}

/** Outlook's one-cell-per-line copy -> rows, using the heading width. */
function oneCellGrid(text: string, qtyOnly: boolean): { rows: string[][]; warn?: string } | null {
  const cells = text.split(/\r?\n/).map(clean).filter(Boolean);
  const isCol = (c: string) => isMonthCell(c) || (qtyOnly && QTY_HDR.test(c));
  const h = cells.findIndex((c, k) => c.length <= 25 && HEAD_START.test(c) && cells.slice(k, k + 12).some(isCol));
  if (h < 0) return null;
  let k = h;
  let seen = false;
  while (k < cells.length && (!seen || isCol(cells[k]) || TRAIL_HDR.test(cells[k]))) {
    if (isCol(cells[k])) seen = true;
    k++;
  }
  const header = cells.slice(h, k);
  // the table ends at "Thanks / Regards" or where a second table (e.g. stock at their warehouse) starts
  const stop = cells.findIndex((c, i) => i >= k && (STOP_RE.test(c) || (c.length > 25 && /:\s*$/.test(c)) || (c.length <= 25 && HEAD_START.test(c) && /desc|name|project|item|qty/i.test(cells[i + 1] ?? ""))));
  const data = cells.slice(k, stop < 0 ? cells.length : stop);
  const w = header.length;
  const monthCols = header.map((c, i) => (isCol(c) ? i : -1)).filter((i) => i >= 0);
  let body: string[][] = [];
  for (let i = 0; i < data.length; i += w) body.push(data.slice(i, i + w));
  if (!body.some((r) => r.length < w || monthCols.some((c) => !isQty(r[c])))) return { rows: [header, ...body] };

  // a missing cell shifts everything: cut rows at each part number instead
  const pc = Math.max(0, header.findIndex(isPartHeader));
  const otherCols = header.map((_, i) => i).filter((i) => i !== pc && !monthCols.includes(i));
  const groups: string[][] = [];
  for (const c of data) {
    if (looksLikePart(c) || !groups.length) groups.push([c]);
    else groups[groups.length - 1].push(c);
  }
  body = groups.map(([part, ...rest]) => {
    const out = Array<string>(w).fill("");
    out[pc] = part;
    const qs = rest.filter((x) => isQty(x));
    const words = rest.filter((x) => !isQty(x));
    monthCols.forEach((c, j) => (out[c] = qs[j] ?? ""));
    otherCols.forEach((c, j) => (out[c] = words[j] ?? ""));
    return out;
  });
  return { rows: [header, ...body], warn: "Some cells were missing in the copied table; rows were matched by part number. Please check the preview." };
}

/** Pasted text (mail body, Excel / Word copy) -> the schedule, or null when no table heading is found. */
export function parseText(text: string, ref: number, qtyOnly = false): ReqTable | null {
  const lines = text.split(/\r?\n/);
  if (lines.filter((l) => l.includes("\t")).length >= 2) return parseGrid(lines.map((l) => l.split("\t")), ref, qtyOnly);
  const g = oneCellGrid(text, qtyOnly);
  if (!g) return null;
  const t = parseGrid(g.rows, ref, qtyOnly);
  if (t && g.warn) t.warnings.unshift(g.warn);
  return t;
}

/** Who sent it and what it is about, from the mail header lines. */
export function mailMeta(text: string) {
  const domains = [...text.matchAll(/^\s*From:[^\n]*/gim)].flatMap((m) => [...m[0].matchAll(/@([\w-]+(?:\.[\w-]+)+)/g)].map((x) => x[1].toLowerCase()));
  const subject = text.match(/^\s*Subject:\s*(.+)$/im)?.[1].trim() ?? "";
  const sentAt = Date.parse(text.match(/^\s*Sent:\s*(.+)$/im)?.[1].trim() ?? "");
  return { domains, subject, sent: Number.isNaN(sentAt) ? null : new Date(sentAt).toISOString().slice(0, 10) };
}

// ---------- Sales plan paste (plan months) ----------

export type MailRow = { part: string; desc: string; qty: (number | null)[]; cutoff: boolean };
export type MailSchedule = { months: { label: string; index: number | null }[]; rows: MailRow[]; warnings: string[] };

/** "Dec'26", "Jan-27", "December 2026", "Dec" -> plan month index (null if outside the plan). */
export function monthIndex(label: string, startMonth: string, n: number): number | null {
  if (!isMonthCell(clean(label))) return null;
  const i = resolveMonths([clean(label)], ymOf(startMonth), [])[0] - ymOf(startMonth);
  return i >= 0 && i < n ? i : null;
}

export function parseMailSchedule(text: string, startMonth: string, n: number): MailSchedule {
  const ref = ymOf(startMonth);
  const t = parseText(text, ref);
  if (!t) return { months: [], rows: [], warnings: ["Could not find the table heading (a line like 'Part Nos')."] };
  const warnings = [...t.warnings];
  const months = t.labels.map((label, j) => {
    const i = t.months[j] - ref;
    return { label, index: i >= 0 && i < n ? i : null };
  });
  months.filter((m) => m.index == null).forEach((m) => warnings.push(`${m.label} is outside this plan's months and was skipped.`));
  const rows = t.rows.map((r) => {
    const qty = Array<number | null>(n).fill(null);
    months.forEach((m, j) => m.index != null && (qty[m.index] = r.qty[j]));
    return { part: r.part, desc: r.desc, qty, cutoff: r.cutoff.some(Boolean) };
  });
  return { months, rows, warnings };
}

const alnum = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Remembered customer part no. first, then the part no. inside our FG code or name (a suggestion to confirm). */
export function matchProduct(part: string, products: Product[]): { id: string; sure: boolean } | null {
  const p = alnum(part);
  if (!p) return null;
  const known = products.find((x) => x.customer_part_no && alnum(x.customer_part_no) === p);
  if (known) return { id: known.id, sure: true };
  const guess = products.find((x) => alnum(x.code) === p) ?? products.find((x) => alnum(x.code).includes(p)) ?? products.find((x) => alnum(x.name).includes(p));
  return guess ? { id: guess.id, sure: false } : null;
}
