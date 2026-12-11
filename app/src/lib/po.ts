// Customer PO: only page 1 matters: PO no., date, and per line the customer part no., description and basic price.

export type PoLine = { partNo: string; description: string; rate: number | null; qty: number | null };
export type PoRead = { poNo: string; poDate: string | null; currency: string; lines: PoLine[] };
export type PoStage = "proto" | "dev" | "mass";
export const STAGE_LABEL: Record<PoStage, string> = { proto: "Proto / sample", dev: "Development", mass: "Mass production" };

/** What the AI tells us to read (JSON only, dates as YYYY-MM-DD). */
export const PO_PROMPT =
  "This is a customer purchase order. Read ONLY the first page. Answer JSON only, no markdown: " +
  '{"po_no": string, "po_date": "YYYY-MM-DD" or null, "currency": string, "lines": [{"part_no": string, "description": string, "rate": number, "qty": number}]}. ' +
  "po_no = the PO / purchase order number (also called PO NO., PO Number, Order No.). " +
  "part_no = the customer's part number of each line item (also called Part no, Supplier Part Number, Material). " +
  "rate = the basic unit price of one piece (Rate, Price, Unit Price) without tax, NOT the line total or amount. " +
  "Convert the PO date to YYYY-MM-DD using the date format written on the PO (for example Date(M/D/Y) means month first; 09.12.2026 means day.month.year). " +
  "Numbers without commas. Do not guess: use null when a value is not on the page.";

const num = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) && String(v ?? "").trim() !== "" ? n : null;
};

export function parsePo(text: string): PoRead | null {
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(text.replace(/^```\w*\s*|```\s*$/g, "").trim());
  } catch {
    return null;
  }
  const poNo = String(j.po_no ?? "").trim();
  if (!poNo || poNo === "null") return null;
  const d = String(j.po_date ?? "");
  return {
    poNo,
    poDate: /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null,
    currency: String(j.currency || "INR").toUpperCase().slice(0, 3),
    lines: (Array.isArray(j.lines) ? j.lines : []).map((l: Record<string, unknown>) => ({
      partNo: String(l.part_no ?? "").trim(),
      description: String(l.description ?? "").replace(/\s+/g, " ").trim(),
      rate: num(l.rate),
      qty: num(l.qty),
    })).filter((l: PoLine) => l.partNo || l.rate != null),
  };
}

const key = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** The PO line for our customer part no.: exact, else one starts with the other (L004302757NCP ~ L004302757NCPAA), else the only line. */
export function pickLine(lines: PoLine[], custPartNo: string): PoLine | null {
  const k = key(custPartNo);
  if (k) {
    const exact = lines.find((l) => key(l.partNo) === k);
    if (exact) return exact;
    const near = lines.find((l) => key(l.partNo).length >= 6 && (k.startsWith(key(l.partNo)) || key(l.partNo).startsWith(k)));
    if (near) return near;
  }
  return lines.length === 1 ? lines[0] : null;
}
