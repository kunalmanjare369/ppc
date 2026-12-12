// PPC planning engine. Pure functions, no I/O: runs on server and in the browser
// (so grids recalculate live while the planner types).
//
// It reproduces the logic of the planner's Excel workbooks
// ("Production Quantity & Manpower Calculation" and "MY-22" MRP), with the
// formula bugs found during analysis fixed (see docs/ANALYSIS.md):
//   - later months netted against Line Stock only instead of Total Stock
//   - safety stock of month 5/6 and requirement of month 5 pointing at wrong columns
//   - MRP month 6 requirement adding "safety days" instead of safety stock

export type Netting = {
  safetyStock: number[];
  requirement: number[]; // gross + SS(m) - SS(m-1): what the month must add
  orders: number[]; // production plan (FG) or purchase requirement (child part)
  closing: number[];
  stockDays: (number | null)[]; // closing / next month's daily demand
  excess: number[]; // closing above safety stock
};

const round = Math.round;

/** Daily demand used for safety stock / stock days of month i: next month's
 *  demand per working day (the Excel convention); last month uses itself. */
export function dailyDemand(gross: number[], wd: number[], i: number): number {
  const j = Math.min(i + 1, gross.length - 1);
  return wd[j] > 0 ? gross[j] / wd[j] : 0;
}

/**
 * Cumulative netting, the heart of both MPS and MRP.
 * Each month we order whatever brings projected closing stock up to that
 * month's safety stock, net of opening stock and everything already ordered.
 */
export function netting(
  gross: number[],
  wd: number[],
  safetyDays: number[],
  openingStock: number,
  packStd = 1,
  additionalFirstMonth = 0,
): Netting {
  const n = gross.length;
  const pack = packStd > 0 ? packStd : 1;
  const out: Netting = { safetyStock: [], requirement: [], orders: [], closing: [], stockDays: [], excess: [] };
  let cumNeed = 0;
  let cumOrd = 0;
  for (let i = 0; i < n; i++) {
    const daily = dailyDemand(gross, wd, i);
    const ss = round(daily * (safetyDays[i] ?? 0));
    out.safetyStock.push(ss);
    out.requirement.push((gross[i] || 0) + ss - (i ? out.safetyStock[i - 1] : 0));
    cumNeed += gross[i] || 0;
    let q = Math.max(0, cumNeed + ss - openingStock - cumOrd);
    q = Math.ceil(q / pack) * pack;
    if (i === 0) q += additionalFirstMonth;
    out.orders.push(q);
    cumOrd += q;
    const closing = openingStock + cumOrd - cumNeed;
    out.closing.push(closing);
    out.stockDays.push(daily > 0 ? closing / daily : null);
    out.excess.push(Math.max(0, closing - ss));
  }
  return out;
}

// ---------- Plan model ----------

export type Line = {
  id: string;
  name: string;
  per_shift_capacity: number;
  man_per_shift: number;
  cycle_time_sec: number | null;
  shift_minutes: number;
};
export type Product = { id: string; code: string; name: string; customer: string | null; line_id: string | null; safety_days: number; customer_part_no?: string | null; pack_size?: number };
export type Part = {
  id: string;
  code: string;
  name: string;
  supplier: string | null;
  unit_rate: number;
  pack_std: number;
  safety_days_first: number;
  safety_days: number;
  source: string | null;
  lead_time_days: number;
};
export type BomRow = { product_id: string; part_id: string; qty: number };
export type Plan = {
  id: string;
  name: string;
  start_month: string; // yyyy-mm-01
  working_days: number[];
  stock_date: string | null;
  available_manpower: number;
  absenteeism_men: number;
  status: string;
  notes: string | null;
  created_at?: string;
};
export type PlanProduct = {
  product_id: string;
  sales: number[];
  safety_days: number;
  fg_stock: number;
  wip: number;
  line_stock: number;
  dispatched?: number; // already dispatched in the first month: only the balance is still to make
};
export type PlanLine = { line_id: string; shifts: (number | null)[] };
export const PART_STOCK_FIELDS = [
  ["store", "Store"],
  ["quality", "Quality"],
  ["npd", "NPD"],
  ["rw", "R/W"],
  ["line_stock", "Line"],
  ["grn_pending", "GRN pend."],
  ["balance_mrp", "Bal. MRP (open PO)"],
  ["git", "GIT"],
  ["balance_prod", "Bal. prod (−)"],
] as const;
export type PartStockField = (typeof PART_STOCK_FIELDS)[number][0];
export type PlanPart = { part_id: string; additional_purchase: number; tentative: number[]; safety_days_first: number | null; safety_days: number | null } & Record<PartStockField, number>;

export type PlanData = {
  plan: Plan;
  lines: Line[];
  products: Product[];
  parts: Part[];
  bom: BomRow[];
  planProducts: PlanProduct[];
  planLines: PlanLine[];
  planParts: PlanPart[];
  /** latest BOM revision per FG (for "BOM changed after this plan was made") */
  bomRevs?: { product_id: string; rev: number; created_at: string }[];
  /** per FG: has it a customer PO, and did the latest PO change the price */
  po?: { product_id: string; has: boolean; part?: string; from?: number; to?: number; po_no?: string }[];
};

export const emptyPlanProduct = (p: Product, n: number): PlanProduct => ({
  product_id: p.id,
  sales: Array(n).fill(0),
  safety_days: p.safety_days,
  fg_stock: 0,
  wip: 0,
  line_stock: 0,
  dispatched: 0,
});
export const emptyPlanPart = (part_id: string, n: number): PlanPart => ({
  part_id,
  store: 0, quality: 0, npd: 0, rw: 0, line_stock: 0, grn_pending: 0, balance_mrp: 0, git: 0, balance_prod: 0,
  additional_purchase: 0,
  tentative: Array(n).fill(0),
  safety_days_first: null,
  safety_days: null,
});

export function monthLabels(start: string, n: number): string[] {
  const [y, m] = start.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 + i, 1));
    return d.toLocaleString("en-US", { month: "short", timeZone: "UTC" }) + "-" + String(d.getUTCFullYear()).slice(2);
  });
}

export const partStock = (pp: PlanPart) =>
  pp.store + pp.quality + pp.npd + pp.rw + pp.line_stock + pp.grn_pending + pp.balance_mrp + pp.git - pp.balance_prod;

const sumArr = (a: number[]) => a.reduce((s, x) => s + (x || 0), 0);
const addInto = (acc: number[], a: number[], k = 1) => a.forEach((x, i) => (acc[i] += (x || 0) * k));

export type FgResult = { product: Product; input: PlanProduct; totalStock: number; net: Netting };
export type LineResult = {
  line: Line;
  planQty: number[];
  requiredShifts: number[];
  shifts: number[];
  shiftOverridden: boolean[];
  capacity: number[];
  diff: number[];
  utilisation: (number | null)[];
  men: number[];
  products: string[];
};
export type PartResult = { part: Part; input: PlanPart; gross: number[]; stock: number; net: Netting; value: number[]; tentDiff: number[]; usedIn: string[] };
export type Alert = { level: "red" | "amber"; area: string; text: string; href?: string };

/** Planned shifts default: required shifts rounded up to 0.1 shift. */
export const autoShifts = (required: number) => Math.ceil(required * 10 - 1e-9) / 10;

export function computePlan(d: PlanData) {
  const n = d.plan.working_days.length;
  const wd = d.plan.working_days;
  const ppBy = new Map(d.planProducts.map((x) => [x.product_id, x]));
  const plBy = new Map(d.planLines.map((x) => [x.line_id, x]));
  const partBy = new Map(d.parts.map((x) => [x.id, x]));
  const ptBy = new Map(d.planParts.map((x) => [x.part_id, x]));

  // 1. MPS: FG production plan
  const fg: FgResult[] = d.products.map((product) => {
    const input = ppBy.get(product.id) ?? emptyPlanProduct(product, n);
    const totalStock = input.fg_stock + input.wip + input.line_stock;
    // month 1: stock is as on today, so only the balance to dispatch (schedule - already dispatched) is still demand
    const gross = input.sales.slice(0, n).map((q, i) => (i ? q : Math.max(0, (q || 0) - (input.dispatched || 0))));
    const net = netting(gross, wd, Array(n).fill(input.safety_days), totalStock, product.pack_size || 1);
    return { product, input, totalStock, net };
  });
  const fgBy = new Map(fg.map((f) => [f.product.id, f]));

  // 2. Line loading, shifts, capacity, manpower
  const lines: LineResult[] = d.lines.map((line) => {
    const planQty = Array(n).fill(0);
    const products: string[] = [];
    fg.filter((f) => f.product.line_id === line.id).forEach((f) => {
      addInto(planQty, f.net.orders);
      products.push(f.product.code);
    });
    const perDay = line.per_shift_capacity;
    const requiredShifts = planQty.map((q, i) => (perDay > 0 && wd[i] > 0 ? q / (perDay * wd[i]) : 0));
    const ov = plBy.get(line.id)?.shifts ?? [];
    const shiftOverridden = requiredShifts.map((_, i) => ov[i] != null);
    const shifts = requiredShifts.map((r, i) => (ov[i] != null ? Number(ov[i]) : autoShifts(r)));
    const capacity = shifts.map((s, i) => round(s * perDay * wd[i]));
    return {
      line,
      planQty,
      requiredShifts,
      shifts,
      shiftOverridden,
      capacity,
      diff: capacity.map((c, i) => c - planQty[i]),
      utilisation: capacity.map((c, i) => (c > 0 ? planQty[i] / c : null)),
      men: shifts.map((s) => s * line.man_per_shift),
      products,
    };
  });
  const unassigned = fg.filter((f) => !f.product.line_id && sumArr(f.net.orders) > 0);
  const manpower = Array.from({ length: n }, (_, i) => lines.reduce((s, l) => s + l.men[i], 0) + d.plan.absenteeism_men);

  // 3. MRP: explode production plan through BOM, then net each child part
  const gross = new Map<string, number[]>();
  const usedIn = new Map<string, Set<string>>();
  for (const b of d.bom) {
    const f = fgBy.get(b.product_id);
    if (!f || !partBy.has(b.part_id)) continue;
    if (!gross.has(b.part_id)) gross.set(b.part_id, Array(n).fill(0));
    addInto(gross.get(b.part_id)!, f.net.orders, b.qty);
    if (!usedIn.has(b.part_id)) usedIn.set(b.part_id, new Set());
    usedIn.get(b.part_id)!.add(f.product.code);
  }
  const parts: PartResult[] = d.parts.map((part) => {
    const input = ptBy.get(part.id) ?? emptyPlanPart(part.id, n);
    const g = gross.get(part.id) ?? Array(n).fill(0);
    const sdFirst = input.safety_days_first ?? part.safety_days_first;
    const sdRest = input.safety_days ?? part.safety_days;
    const stock = partStock(input);
    const net = netting(g, wd, Array.from({ length: n }, (_, i) => (i === 0 ? sdFirst : sdRest)), stock, part.pack_std, input.additional_purchase);
    return {
      part,
      input,
      gross: g,
      stock,
      net,
      value: net.closing.map((c) => c * part.unit_rate),
      tentDiff: net.orders.map((o, i) => o - (input.tentative[i] || 0)),
      usedIn: [...(usedIn.get(part.id) ?? [])],
    };
  });

  // 4. Supplier schedule
  const suppliers = new Map<string, { supplier: string; parts: number; orders: number[]; value: number[]; stockValue: number[] }>();
  for (const p of parts) {
    if (sumArr(p.net.orders) === 0 && sumArr(p.gross) === 0) continue;
    const key = p.part.supplier?.trim() || "(no supplier)";
    if (!suppliers.has(key)) suppliers.set(key, { supplier: key, parts: 0, orders: Array(n).fill(0), value: Array(n).fill(0), stockValue: Array(n).fill(0) });
    const s = suppliers.get(key)!;
    s.parts++;
    addInto(s.orders, p.net.orders);
    addInto(s.value, p.net.orders, p.part.unit_rate);
    addInto(s.stockValue, p.value);
  }

  // 5. Alerts: what the planner must act on
  const alerts: Alert[] = [];
  const months = monthLabels(d.plan.start_month, n);
  for (const l of lines)
    l.diff.forEach((x, i) => {
      if (x < 0) alerts.push({ level: "red", area: "Capacity", text: `${l.line.name}: short by ${-x} pcs in ${months[i]} (load ${pct(l.utilisation[i])})`, href: "capacity" });
    });
  for (const f of unassigned) alerts.push({ level: "amber", area: "Masters", text: `${f.product.code} has a production plan but no assembly line`, href: "/masters/products" });
  const withBom = new Set(d.bom.map((b) => b.product_id));
  for (const f of fg)
    if (!withBom.has(f.product.id) && sumArr(f.net.orders) > 0)
      alerts.push({ level: "amber", area: "BOM", text: `${f.product.code} is planned but has no BOM, so no material will be planned`, href: `/masters/products/${f.product.id}` });
  for (const p of parts) {
    if (p.gross[0] > 0 && p.stock < p.gross[0] && p.net.orders[0] > 0)
      alerts.push({ level: "red", area: "Material", text: `${p.part.code} ${p.part.name}: stock ${p.stock} covers only ${Math.max(0, round((p.stock / p.gross[0]) * wd[0]))} of ${wd[0]} days this month`, href: "mrp" });
    if (sumArr(p.gross) > 0 && !p.part.unit_rate) alerts.push({ level: "amber", area: "Masters", text: `${p.part.code} has demand but no unit rate`, href: "/masters/parts" });
  }
  const planned = new Set(fg.filter((f) => sumArr(f.net.orders) > 0 || sumArr(f.input.sales.slice(0, n)) > 0).map((f) => f.product.id));
  const code = new Map(d.products.map((p) => [p.id, p.code]));
  for (const r of d.bomRevs ?? [])
    if (r.rev > 0 && planned.has(r.product_id) && d.plan.created_at && r.created_at > d.plan.created_at)
      alerts.push({ level: "amber", area: "BOM", text: `BOM of ${code.get(r.product_id)} changed on ${r.created_at.slice(0, 10).split("-").reverse().join(".")} (Rev ${r.rev}), after this plan was made: check the MRP`, href: `/masters/products/${r.product_id}` });
  const noPo = (d.po ?? []).filter((x) => !x.has && planned.has(x.product_id)).map((x) => code.get(x.product_id));
  if (noPo.length) alerts.push({ level: "amber", area: "PO", text: `${noPo.length} FG${noPo.length > 1 ? "s have" : " has"} customer demand but no customer PO: ${noPo.slice(0, 8).join(", ")}${noPo.length > 8 ? " …" : ""}`, href: "/regular" });
  for (const x of d.po ?? [])
    if (x.from != null && x.to != null && planned.has(x.product_id))
      alerts.push({ level: "amber", area: "PO", text: `Price changed on the latest PO ${x.po_no} for ${x.part} (${code.get(x.product_id)}): ${x.from} → ${x.to}`, href: "/regular" });
  manpower.forEach((m, i) => {
    if (d.plan.available_manpower && m > d.plan.available_manpower)
      alerts.push({ level: "amber", area: "Manpower", text: `${months[i]}: need ${fmt1(m)} operators, available ${d.plan.available_manpower}`, href: "capacity" });
  });

  const totals = {
    sales: sumCols(fg.map((f) => f.input.sales.slice(0, n)), n),
    production: sumCols(fg.map((f) => f.net.orders), n),
    fgClosing: sumCols(fg.map((f) => f.net.closing), n),
    purchaseValue: sumCols(parts.map((p) => p.net.orders.map((o) => o * p.part.unit_rate)), n),
    rmStockValue: sumCols(parts.map((p) => p.value), n),
    openingRmValue: parts.reduce((s, p) => s + p.stock * p.part.unit_rate, 0),
  };

  return { months, wd, fg, lines, unassigned, manpower, parts, suppliers: [...suppliers.values()], alerts, totals };
}
export type PlanResult = ReturnType<typeof computePlan>;

function sumCols(rows: number[][], n: number) {
  const out = Array(n).fill(0);
  rows.forEach((r) => addInto(out, r));
  return out;
}
export const pct = (x: number | null) => (x == null ? "–" : Math.round(x * 100) + "%");
export const fmt1 = (x: number) => (Math.round(x * 10) / 10).toString();

// ---------- Daily production (plan vs actual) ----------

export type DailyEntry = { prod_date: string; product_id: string; line_id: string | null; actual_qty: number; rejected_qty: number; downtime_min: number };

/** Month-to-date adherence and the daily run-rate needed to still hit the monthly plan. */
export function adherence(monthPlan: number, entries: DailyEntry[], workingDays: number, daysWorked: number) {
  const actual = entries.reduce((s, e) => s + e.actual_qty, 0);
  const rejected = entries.reduce((s, e) => s + e.rejected_qty, 0);
  const daysLeft = Math.max(0, workingDays - daysWorked);
  const proRata = workingDays > 0 ? (monthPlan * daysWorked) / workingDays : 0;
  const balance = Math.max(0, monthPlan - actual);
  return {
    actual,
    rejected,
    balance,
    proRata: round(proRata),
    adherence: proRata > 0 ? actual / proRata : null,
    requiredPerDay: daysLeft > 0 ? Math.ceil(balance / daysLeft) : balance,
    rejectionRate: actual + rejected > 0 ? rejected / (actual + rejected) : 0,
  };
}
