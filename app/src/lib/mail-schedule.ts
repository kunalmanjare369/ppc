// Reads a customer schedule pasted from an e-mail body (Outlook / Gmail table copied as text).
// Handles both shapes a copied table arrives in:
//   - one row per line, cells separated by tabs
//   - one cell per line (blank lines between), as Outlook often gives
// Only the first (latest) table in the thread is read: parsing stops at "Thanks / Regards / From:".
import type { Product } from "./engine.ts";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_RE = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*['’`\-\/ ]?\s*(\d{2}|\d{4})?$/i;
const STOP_RE = /^(thanks|thank you|regards|best regards|warm regards|from:|sent:|-{3,}|_{3,})/i;
const ZERO_WORDS = /^(cut\s*-?\s*off|nil|na|n\/a|-+|–|0|stop|discontinued|no\s*req\.?|no\s*schedule)$/i;

export type MailRow = { part: string; desc: string; qty: (number | null)[]; cutoff: boolean };
export type MailSchedule = { months: { label: string; index: number | null }[]; rows: MailRow[]; warnings: string[] };

const clean = (s: string) => s.replace(/[ ​]/g, " ").trim();
const isQty = (s: string) => s === "" || ZERO_WORDS.test(s) || /^[\d,]+(\.\d+)?$/.test(s);
const qtyOf = (s: string): number | null => (s === "" ? null : ZERO_WORDS.test(s) ? 0 : Number(s.replace(/,/g, "")));
const looksLikePart = (s: string) => /[a-z]/i.test(s) && /\d/.test(s) && !/\s/.test(s) && s.length >= 4;

/** "Dec'26", "Jan-27", "December 2026", "Dec" -> plan month index (null if outside the plan). */
export function monthIndex(label: string, startMonth: string, n: number): number | null {
  const m = clean(label).match(MONTH_RE);
  if (!m) return null;
  const mon = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
  const [sy, sm] = startMonth.split("-").map(Number); // plan start, 1-based month
  let y = m[2] ? Number(m[2].length === 2 ? "20" + m[2] : m[2]) : sy;
  if (!m[2] && mon + 1 < sm - 1) y++; // no year: assume the coming occurrence
  const i = y * 12 + mon - (sy * 12 + sm - 1);
  return i >= 0 && i < n ? i : null;
}
const isMonth = (s: string) => MONTH_RE.test(clean(s));

export function parseMailSchedule(text: string, startMonth: string, n: number): MailSchedule {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+$/, ""));
  const warnings: string[] = [];
  // the heading: a "Part No" style cell followed (same line or next few cells) by month headings
  const nextCells = (k: number) => lines.slice(k, k + 30).flatMap((l) => l.split("\t")).map(clean).filter(Boolean).slice(0, 12);
  const h = lines.findIndex((l, k) => clean(l).split("\t")[0].length <= 25 && /^(part|item|material|customer\s*part|cust\.?\s*part|sr|s\.?\s*no)/i.test(clean(l)) && nextCells(k).some(isMonth));
  if (h < 0) return { months: [], rows: [], warnings: ["Could not find the table heading (a line like 'Part Nos')."] };

  let header: string[];
  let body: string[][];
  const stopAt = (from: number) => {
    const i = lines.findIndex((l, k) => k >= from && STOP_RE.test(clean(l)));
    return i < 0 ? lines.length : i;
  };

  if (lines[h].includes("\t")) {
    header = lines[h].split("\t").map(clean);
    const end = stopAt(h + 1);
    body = lines.slice(h + 1, end).filter((l) => clean(l)).map((l) => l.split("\t").map(clean));
  } else {
    // one cell per line: heading cells run until the last month heading
    const cells = lines.slice(h).map(clean).filter(Boolean);
    let k = 0;
    let seenMonth = false;
    while (k < cells.length && (!seenMonth || isMonth(cells[k]))) {
      if (isMonth(cells[k])) seenMonth = true;
      k++;
    }
    header = cells.slice(0, k);
    const stop = cells.findIndex((c, i) => i >= k && STOP_RE.test(c));
    const data = cells.slice(k, stop < 0 ? cells.length : stop);
    const w = header.length;
    const monthCols = header.map((c, i) => (isMonth(c) ? i : -1)).filter((i) => i >= 0);
    body = [];
    for (let i = 0; i < data.length; i += w) body.push(data.slice(i, i + w));
    // a missing cell shifts everything: fall back to cutting rows at each part number
    if (body.some((r) => r.length < w || monthCols.some((c) => !isQty(r[c])))) {
      body = [];
      for (const c of data) {
        if (looksLikePart(c) || !body.length) body.push([c]);
        else body[body.length - 1].push(c);
      }
      const nm = monthCols.length;
      body = body.map((r) => {
        const out = Array<string>(w).fill("");
        out[0] = r[0];
        const tail = r.slice(1);
        const qtys = tail.slice(-nm);
        monthCols.forEach((c, j) => (out[c] = qtys[j] ?? ""));
        out[1] = tail.slice(0, Math.max(0, tail.length - nm)).join(" ");
        return out;
      });
      warnings.push("Some cells were missing in the copied table; rows were matched by part number. Please check the preview.");
    }
  }

  const partCol = Math.max(0, header.findIndex((c) => /part|item|material|code/i.test(c)));
  const descCol = header.findIndex((c) => /desc|name|model/i.test(c));
  const monthCols = header.map((c, i) => ({ i, label: c })).filter((c) => isMonth(c.label));
  if (!monthCols.length) warnings.push("No month columns found in the heading (expected e.g. Dec'26, Jan-27).");
  const months = monthCols.map((c) => ({ label: c.label, index: monthIndex(c.label, startMonth, n) }));
  months.filter((m) => m.index == null).forEach((m) => warnings.push(`${m.label} is outside this plan's months and was skipped.`));

  const rows: MailRow[] = [];
  for (const r of body) {
    const part = clean(r[partCol] ?? "");
    if (!part || /total/i.test(part)) continue;
    const qty = Array<number | null>(n).fill(null);
    let cutoff = false;
    monthCols.forEach((c, j) => {
      const v = clean(r[c.i] ?? "");
      if (!isQty(v)) return warnings.push(`${part}: "${v}" under ${c.label} is not a quantity, skipped.`);
      if (v && ZERO_WORDS.test(v) && v !== "0") cutoff = true;
      const idx = months[j].index;
      if (idx != null) qty[idx] = qtyOf(v);
    });
    rows.push({ part, desc: descCol >= 0 ? clean(r[descCol] ?? "") : "", qty, cutoff });
  }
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
