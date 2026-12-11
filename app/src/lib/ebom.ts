// R&D engineering BOM ("BILL OF MATERIAL/PART LIST"): one Excel or PDF per new part.
// Header: product, model, customer, customer part no., development / production no.
// Rows: S. No. (1, 1.1, 1.1.2 …), description, manufacturer part no., make, SAP code, unit, norm, legend, remark.

type V = string | number | boolean | Date | null | undefined;

export type EbomItem = {
  sno: string; level: number; desc: string; mfr: string; make: string;
  codes: string[]; unit: string; norm: number | null; remark: string;
};
export type Ebom = {
  product: string; model: string; customer: string; customerPartNo: string;
  devNo: string; prodNo: string; doc: string; rev: string; date: string;
  fgCode: string; items: EbomItem[];
};
export type BomLine = { code: string; name: string; make: string; unit: string; qty: number; sno: string; alt: string[] };
export type Skipped = { sno: string; desc: string; reason: string };

const txt = (v: V) => (v == null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v)).replace(/ /g, " ").trim();
const NIL = /^(-+|n\/?a|nil)$/i;
const CODE = /^[A-Z0-9][A-Z0-9._-]{3,}$/i;

const LABELS: Record<string, RegExp> = {
  product: /^product\b/i,
  model: /^model\b/i,
  customer: /^customer\s*name\b/i,
  customerPartNo: /^customer\s*part\s*no\b/i,
  doc: /^document\s*no\b/i,
  rev: /^revision\b/i,
  date: /^date\b/i,
};
const isLabel = (s: string) => Object.values(LABELS).some((r) => r.test(s)) || /^(napino\s*part|page\s*no)/i.test(s);

/** "Development No :- DEV-SK-08251 Production No :- 190750112100986" */
const devProd = (s: string) => ({
  dev: s.match(/development\s*no\.?\s*[:\-–]*\s*([A-Z0-9][\w-]*)/i)?.[1] ?? "",
  prod: s.match(/production\s*no\.?\s*[:\-–]*\s*([A-Z0-9][\w-]*)/i)?.[1] ?? "",
});
/** "0.1 gm TO 0.3 gm" → 0.3: plan with the upper norm. */
const norm = (s: string) => {
  const n = [...s.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
  return n.length ? Math.max(...n) : null;
};

export function parseEbom(grid: V[][]): Ebom | null {
  const rows = grid.map((r) => Array.from(r ?? [], txt));
  const hi = rows.findIndex((r) => r.some((c) => /^s\.?\s*no\b/i.test(c)) && r.some((c) => /sap\s*code/i.test(c)));
  if (hi < 0) return null;
  const head = rows[hi];
  const col = (re: RegExp) => head.findIndex((c) => re.test(c));
  const c = {
    sno: col(/^s\.?\s*no/i), desc: col(/description/i), mfr: col(/manufacturer|mfr/i), make: col(/^make$/i),
    sap: col(/sap\s*code/i), unit: col(/^unit/i), norm: col(/^(norm|qty|quantity)/i), remark: col(/^remark/i),
  };

  const field = (re: RegExp) => {
    for (const r of rows.slice(0, hi))
      for (let i = 0; i < r.length; i++) {
        const m = r[i].match(re);
        if (!m) continue;
        const rest = r[i].slice(m[0].length).replace(/^[\s./:\-]*(rev(ision)?\.?\s*no\.?)?[\s:.\-]*/i, "").trim();
        if (rest) return rest;
        const next = r.slice(i + 1).find((x) => x && x !== r[i] && !isLabel(x));
        if (next) return next;
      }
    return "";
  };

  const items: EbomItem[] = [];
  for (const r of rows.slice(hi + 1)) {
    if (/^(remarks?|note)\b/i.test(r.find(Boolean) ?? "")) break;
    const sno = r[c.sno] ?? "";
    if (!/^\d+(\.\d+)*$/.test(sno)) continue;
    const desc = r[c.desc] || r[c.desc + 1] || "";
    const codes = (r[c.sap] ?? "").split(/[\/,;\s]+/).filter((x) => CODE.test(x) && !NIL.test(x));
    items.push({
      sno, level: sno.split(".").length, desc, mfr: r[c.mfr] ?? "", make: c.make >= 0 ? r[c.make] ?? "" : "",
      codes, unit: r[c.unit] || "Nos", norm: norm(r[c.norm] ?? ""), remark: c.remark >= 0 ? r[c.remark] ?? "" : "",
    });
  }
  if (!items.length) return null;

  const top = items.find((x) => x.level === 1) ?? items[0];
  const headDp = devProd(rows.slice(0, hi).flat().join("\n"));
  const topDp = devProd(top.mfr);
  return {
    product: field(LABELS.product) || top.desc,
    model: field(LABELS.model),
    customer: field(LABELS.customer),
    customerPartNo: field(LABELS.customerPartNo),
    devNo: headDp.dev || topDp.dev,
    prodNo: headDp.prod || topDp.prod,
    doc: field(LABELS.doc),
    rev: field(LABELS.rev),
    date: field(LABELS.date),
    fgCode: top.codes[0] ?? "",
    items,
  };
}

/** Prefer the semi-finished code (SFG… = our PCBA) when a row gives two codes. */
const pick = (codes: string[]) => codes.find((x) => /^SFG/i.test(x)) ?? codes[0];

/**
 * Child parts of the FG, flattened for planning:
 * - a row with a SAP code is one part we stock (what is listed under it is inside it, made by the supplier);
 * - a row without a code that has rows under it (sub-assembly) passes its qty down to them;
 * - a row without a code and nothing under it is reported, not guessed.
 */
export function bomLines(e: Ebom): { lines: BomLine[]; skipped: Skipped[] } {
  const top = e.items.find((x) => x.level === 1) ?? e.items[0];
  const kids = (p: EbomItem) => e.items.filter((x) => x.level === p.level + 1 && x.sno.startsWith(p.sno + "."));
  const lines = new Map<string, BomLine>();
  const skipped: Skipped[] = [];
  const visit = (it: EbomItem, mult: number) => {
    const qty = (it.norm ?? 1) * mult;
    if (it.codes.length) {
      const code = pick(it.codes).toUpperCase();
      const had = lines.get(code);
      lines.set(code, had ? { ...had, qty: had.qty + qty } : { code, name: it.desc, make: it.make, unit: it.unit, qty, sno: it.sno, alt: it.codes.filter((x) => x.toUpperCase() !== code) });
    } else if (kids(it).length) kids(it).forEach((k) => visit(k, qty));
    else skipped.push({ sno: it.sno, desc: it.desc, reason: "no SAP code" });
  };
  kids(top).forEach((k) => visit(k, top.norm ?? 1));
  return { lines: [...lines.values()], skipped };
}

/** RFG… = development code, FG… = mass production. */
export const fgStage = (code: string) => (/^RFG/i.test(code) ? "Development" : /^FG/i.test(code) ? "Mass production" : "");
