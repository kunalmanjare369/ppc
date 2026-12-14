// Customer demand: every uploaded schedule is kept; for each delivery location, part and month
// the most recently received schedule wins. A newer mail that leaves a part out does not zero it
// (customers often send partial updates, e.g. "updated schedule for MY26" with 5 parts).

export type Customer = { id: string; name: string; mail_domains: string | null; notes: string | null };
export type CustLocation = { id: string; customer_id: string; city: string; state: string | null; plant: string | null; address: string | null; gstin: string | null };
/** Dispatch-to company (consignee) of a location, with its own address. Bill to = the customer. */
export type ShipTo = { id: string; location_id: string; company: string; address: string | null; gstin: string | null };
export type CustPart = { customer_id: string; customer_part_no: string; product_id: string | null; description: string | null; rnd_sent_on?: string | null; rnd_followup_on?: string | null; rnd_followups?: number; rnd_note?: string | null; model?: string | null };
export type Schedule = { id: string; customer_id: string; received_on: string; subject: string | null; created_at: string; kind?: "schedule" | "trial" };
export type ScheduleLine = { schedule_id: string; location_id: string; customer_part_no: string; description: string | null; month: string; qty: number; firm: boolean; cutoff: boolean; ship_to_id?: string | null };

export type Cell = { qty: number; firm: boolean; cutoff: boolean; prev: number | null };
/** missed: later schedules for the same delivery location that left this part out; missingSince: the first of them. */
export type DemandRow = { location_id: string; ship_to_id: string | null; customer_id: string; part: string; desc: string; cells: Map<string, Cell>; received_on: string; missed: number; missingSince: string | null };
/** A part left out of this many later mails (same location) is flagged as probably dropped by the customer. */
export const DROPPED_AFTER = 2;

export const partKey = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const locationName = (l: Pick<CustLocation, "city" | "plant">) => [l.plant, l.city].filter(Boolean).join(", ");

export function latestDemand(schedules: Schedule[], lines: ScheduleLine[]): DemandRow[] {
  // trial parts (from marketing) are planned apart: never in the regular demand
  const order = schedules.filter((s) => s.kind !== "trial").sort((a, b) => (a.received_on + a.created_at).localeCompare(b.received_on + b.created_at));
  const byId = new Map(order.map((s, i) => [s.id, { s, i }]));
  const sorted = lines.filter((l) => byId.has(l.schedule_id)).sort((a, b) => byId.get(a.schedule_id)!.i - byId.get(b.schedule_id)!.i);
  const out = new Map<string, DemandRow>();
  const lastIn = new Map<string, number>(); // row key → index of the latest schedule that has it
  const locScheds = new Map<string, Set<number>>(); // location → schedules with lines for it
  for (const l of sorted) {
    const { s, i } = byId.get(l.schedule_id)!;
    // one demand per delivery location + part: the dispatch-to company is a detail of the latest line,
    // so changing it between mails does not create a second demand
    const key = l.location_id + "|" + partKey(l.customer_part_no);
    let d = out.get(key);
    if (!d) out.set(key, (d = { location_id: l.location_id, ship_to_id: null, customer_id: s.customer_id, part: l.customer_part_no, desc: "", cells: new Map(), received_on: s.received_on, missed: 0, missingSince: null }));
    d.ship_to_id = l.ship_to_id ?? null;
    lastIn.set(key, i);
    if (!locScheds.has(l.location_id)) locScheds.set(l.location_id, new Set());
    locScheds.get(l.location_id)!.add(i);
    const old = d.cells.get(l.month);
    d.cells.set(l.month, { qty: l.qty, firm: l.firm, cutoff: l.cutoff, prev: old && old.qty !== l.qty ? old.qty : null });
    d.desc = l.description || d.desc;
    d.received_on = s.received_on;
  }
  for (const [key, d] of out) {
    const later = [...(locScheds.get(d.location_id) ?? [])].filter((i) => i > lastIn.get(key)!).sort((a, b) => a - b);
    d.missed = later.length;
    d.missingSince = later.length ? order[later[0]].received_on : null;
  }
  return [...out.values()];
}
