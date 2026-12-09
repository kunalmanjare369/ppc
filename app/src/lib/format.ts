// Number formatting shared by server and client components.
const nf = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
export const fmt = (v: unknown) => (typeof v === "number" ? (Number.isFinite(v) ? nf.format(v) : "∞") : v == null ? "" : String(v));
export const money = (v: number) => "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(v);
export const lakh = (v: number) => "₹" + (v / 1e5).toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " L";
export const toNum = (s: string) => {
  const x = Number(String(s).replace(/,/g, "").trim());
  return Number.isFinite(x) ? x : 0;
};
