// Today's plan: daily target per FG, clear-to-build against child-part stock,
// line capacity with the operators actually assigned, and what to pull forward.
import type { BomRow } from "./engine.ts";

export type DayFg = {
  id: string;
  lineId: string | null;
  target: number; // run-rate needed today to still hit the month (balance / days left)
  cover: number | null; // FG stock days: lower = more urgent
  monthBalance: number; // still to produce this month
};
export type DayLine = { id: string; capPerShift: number; menStd: number; shifts: number; men: number }; // men = operators per shift
export type DayInput = {
  fgs: DayFg[];
  bom: BomRow[];
  stock: Map<string, number>; // part id -> usable today (shortage overrides already applied)
  lines: DayLine[];
  qty: Map<string, number>; // planner's own "plan today" per FG
};
export type DayFgResult<F extends DayFg = DayFg> = F & {
  rank: number;
  materialAllows: number; // what stock still allows when this FG's turn comes (Infinity = no BOM)
  plan: number;
  short: number; // target not covered by material
  limiting: { partId: string; need: number; have: number } | null;
  pullForward: number; // extra this FG could still make today (material, line capacity, month balance)
};
export type DayLineResult = DayLine & { capacity: number; plan: number; load: number | null; menNeeded: number; freeMen: number; blocked: number };

/** Line output scales with the crew: 6 of 8 operators = 75 % of rated capacity. */
export const lineCapacity = (l: Pick<DayLine, "capPerShift" | "menStd" | "shifts" | "men">) =>
  Math.floor(l.capPerShift * l.shifts * (l.menStd > 0 ? Math.min(1, l.men / l.menStd) : 1));

/** Generic so the caller's extra FG fields (code, name…) come back on each result. */
export function dayPlan<F extends DayFg>(d: DayInput & { fgs: F[] }): { fgs: DayFgResult<F>[]; lines: DayLineResult[] } {
  const bomOf = new Map<string, BomRow[]>();
  d.bom.forEach((b) => b.qty > 0 && bomOf.set(b.product_id, [...(bomOf.get(b.product_id) ?? []), b]));
  const stock = new Map(d.stock);
  const capLeft = new Map(d.lines.map((l) => [l.id, lineCapacity(l)]));
  const allows = (id: string) => {
    const rows = bomOf.get(id) ?? [];
    let best = Infinity;
    let lim: DayFgResult["limiting"] = null;
    for (const b of rows) {
      const have = Math.max(0, stock.get(b.part_id) ?? 0);
      const n = Math.floor(have / b.qty);
      if (n < best) {
        best = n;
        lim = { partId: b.part_id, need: 0, have };
      }
    }
    return { n: best, lim };
  };

  // most urgent first: lowest FG stock cover, then biggest target
  const order = [...d.fgs].sort((a, b) => (a.cover ?? 1e9) - (b.cover ?? 1e9) || b.target - a.target);
  const out = new Map<string, DayFgResult<F>>();
  order.forEach((f, rank) => {
    const { n, lim } = allows(f.id);
    const cap = f.lineId ? capLeft.get(f.lineId) ?? 0 : Infinity;
    const plan = Math.max(0, Math.min(d.qty.get(f.id) ?? Math.min(f.target, n, cap), n));
    for (const b of bomOf.get(f.id) ?? []) stock.set(b.part_id, (stock.get(b.part_id) ?? 0) - plan * b.qty);
    if (f.lineId) capLeft.set(f.lineId, cap - plan);
    const short = Math.max(0, f.target - Math.min(f.target, n));
    const limPart = lim && short > 0 ? bomOf.get(f.id)!.find((b) => b.part_id === lim.partId)! : null;
    out.set(f.id, {
      ...f,
      rank: rank + 1,
      materialAllows: n,
      plan,
      short,
      limiting: limPart && lim ? { partId: lim.partId, have: lim.have, need: f.target * limPart.qty } : null,
      pullForward: 0,
    });
  });

  // second pass: spare line capacity -> FGs on that line with material left and month balance left
  for (const f of order) {
    const r = out.get(f.id)!;
    if (!f.lineId || d.qty.has(f.id)) continue;
    const room = Math.min(capLeft.get(f.lineId) ?? 0, allows(f.id).n, Math.max(0, f.monthBalance - r.plan));
    if (room > 0 && r.plan >= Math.min(f.target, r.materialAllows)) {
      r.pullForward = room;
      capLeft.set(f.lineId, (capLeft.get(f.lineId) ?? 0) - room);
      for (const b of bomOf.get(f.id) ?? []) stock.set(b.part_id, (stock.get(b.part_id) ?? 0) - room * b.qty);
    }
  }

  const fgs = d.fgs.map((f) => out.get(f.id)!);
  const lines = d.lines.map((l): DayLineResult => {
    const mine = fgs.filter((f) => f.lineId === l.id);
    const plan = mine.reduce((s, f) => s + f.plan, 0);
    const capacity = lineCapacity(l);
    const menNeeded = plan > 0 && l.shifts > 0 ? l.menStd : 0; // per shift
    return { ...l, capacity, plan, load: capacity > 0 ? plan / capacity : null, menNeeded, freeMen: l.men - menNeeded, blocked: mine.filter((f) => f.short > 0).length };
  });
  return { fgs, lines };
}

/**
 * Splits a line's day plan into shifts A/B/C. FGs run back to back in priority order (one setup per FG
 * per day; an FG that carries over into the next shift needs no new setup), filling each shift in turn.
 */
export function splitShifts<T extends { id: string; plan: number }>(items: T[], capacity: number, shifts: number) {
  const names = ["A", "B", "C"].slice(0, Math.max(0, Math.min(3, Math.ceil(shifts))));
  if (!names.length) return [];
  const per = capacity / names.length;
  const out = names.map((shift) => ({ shift, items: [] as { item: T; qty: number }[], load: 0 }));
  let s = 0;
  for (const it of items) {
    let left = it.plan;
    while (left > 0) {
      const room = per - out[s].load;
      const q = s === out.length - 1 ? left : Math.min(left, Math.max(0, Math.floor(room)));
      if (q > 0) {
        out[s].items.push({ item: it, qty: q });
        out[s].load += q;
        left -= q;
      }
      if (left > 0) s = Math.min(s + 1, out.length - 1);
    }
  }
  return out;
}
