import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { PlanData, Plan } from "@/lib/engine";
import { latestDemand, partKey, type Customer, type CustLocation, type CustPart, type Schedule, type ScheduleLine, type ShipTo } from "@/lib/demand";
import { poRates } from "@/lib/price";
import type { Holiday, PlanRec, Prod, ProdPlanData, Stock } from "@/lib/prodplan";

async function all<T>(q: PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function listPlans() {
  const sb = await createClient();
  return all<Plan & { created_at: string }>(sb.from("plans").select("*").order("start_month", { ascending: false }).order("created_at", { ascending: false }));
}

/** Latest plan whose month horizon includes this date, and the month's index in it. */
export async function planForDate(date: string) {
  const [dy, dm] = date.split("-").map(Number);
  for (const p of await listPlans()) {
    const [y, m] = p.start_month.split("-").map(Number);
    const mIdx = (dy - y) * 12 + (dm - m);
    if (mIdx >= 0 && mIdx < p.working_days.length) return { plan: p, mIdx };
  }
  return null;
}

export async function latestPlanId(): Promise<string | null> {
  return (await listPlans())[0]?.id ?? null;
}

// cache(): the plan layout and the page share one fetch per request
export const getPlan = cache(async (id: string) => {
  const sb = await createClient();
  const { data } = await sb.from("plans").select("*").eq("id", id).maybeSingle();
  return data as Plan | null;
});

export const loadPlan = cache(async (id: string): Promise<PlanData | null> => {
  const sb = await createClient();
  const [plan, lines, products, parts, bom, planProducts, planLines, planParts] = await Promise.all([
    getPlan(id),
    all(sb.from("lines").select("*").order("sort").order("name")),
    all(sb.from("products").select("*").eq("active", true).order("sort").order("code")),
    all(sb.from("parts").select("*").order("code").limit(10000)),
    all(sb.from("bom").select("*").limit(50000)),
    all(sb.from("plan_products").select("*").eq("plan_id", id).limit(10000)),
    all(sb.from("plan_lines").select("*").eq("plan_id", id)),
    all(sb.from("plan_parts").select("*").eq("plan_id", id).limit(10000)),
  ]);
  if (!plan) return null;
  const [revs, links, pos] = await Promise.all([
    all<{ product_id: string; rev: number; created_at: string }>(sb.from("bom_revisions").select("product_id, rev, created_at").order("rev").limit(50000)),
    all<{ customer_id: string; customer_part_no: string; product_id: string | null }>(sb.from("customer_parts").select("customer_id, customer_part_no, product_id").not("product_id", "is", null).limit(10000)),
    all<{ customer_id: string; customer_part_no: string; po_no: string; rate: number | null; created_at: string }>(
      sb.from("customer_pos").select("customer_id, customer_part_no, po_no, rate, created_at").order("created_at", { ascending: false }).limit(10000),
    ),
  ]);
  const bomRevs = [...new Map(revs.map((r) => [r.product_id, r])).values()]; // ordered by rev: the last one wins
  const posOf = (c: string, no: string) => pos.filter((x) => x.customer_id === c && x.customer_part_no === no);
  const recent = new Date(Date.now() - 45 * 864e5).toISOString(); // a price change is news for 45 days
  const po = [...new Set(links.map((l) => l.product_id!))].map((product_id) => {
    const mine = links.filter((l) => l.product_id === product_id).map((l) => ({ l, list: posOf(l.customer_id, l.customer_part_no) }));
    const ch = mine.find(({ list }) => list[0]?.created_at > recent && list[0].rate != null && list[1]?.rate != null && Number(list[0].rate) !== Number(list[1].rate));
    return { product_id, has: mine.some(({ list }) => list.length > 0), ...(ch && { part: ch.l.customer_part_no, po_no: ch.list[0].po_no, from: Number(ch.list[1].rate), to: Number(ch.list[0].rate) }) };
  });
  return { plan, lines, products, parts, bom, planProducts, planLines, planParts, bomRevs, po } as PlanData;
});

export async function loadMasters() {
  const sb = await createClient();
  const [lines, products, parts] = await Promise.all([
    all<{ id: string; name: string }>(sb.from("lines").select("*").order("sort").order("name")),
    all<{ id: string; code: string; name: string; line_id: string | null }>(sb.from("products").select("*").order("sort").order("code")),
    all<{ id: string; code: string; name: string }>(sb.from("parts").select("*").order("code").limit(10000)),
  ]);
  return { lines, products, parts };
}

/** Customers, their locations, part links, every uploaded schedule, and the FG list. */
export async function loadDemandData() {
  const sb = await createClient();
  const [customers, locations, links, schedules, lines, products, shipTos] = await Promise.all([
    all<Customer>(sb.from("customers").select("*").order("name")),
    all<CustLocation>(sb.from("customer_locations").select("*").order("city")),
    all<CustPart>(sb.from("customer_parts").select("*")),
    all<Schedule>(sb.from("schedules").select("*").order("received_on", { ascending: false }).order("created_at", { ascending: false })),
    all<ScheduleLine>(sb.from("schedule_lines").select("*").limit(100000)),
    all<{ id: string; code: string; name: string; customer: string | null }>(sb.from("products").select("id, code, name, customer").eq("active", true).order("code")),
    all<ShipTo>(sb.from("ship_to_parties").select("*").order("created_at")),
  ]);
  return { customers, locations, links, schedules, lines, products, shipTos };
}
export type DemandData = Awaited<ReturnType<typeof loadDemandData>>;

/** Everything the production plan is calculated from (Production planning, Capacity & manpower). */
export async function loadProdPlan(): Promise<ProdPlanData> {
  const sb = await createClient();
  const [data, products, stock, plans, holidays, poRate] = await Promise.all([
    loadDemandData(),
    all<Prod>(sb.from("products").select("id, code, name, customer, pack_size, price").eq("active", true).order("code")),
    all<Stock>(sb.from("fg_stock").select("product_id, kind, qty, as_on").in("kind", ["mfg", "mwip", "mwh", "mtr"])),
    all<PlanRec>(sb.from("prod_plans").select("*")),
    all<Holiday>(sb.from("holidays").select("day, name").order("day")),
    poRates(sb),
  ]);
  // customer schedules per FG and month: the latest mail of each delivery location, all locations added up
  const link = new Map(data.links.map((l) => [l.customer_id + "|" + partKey(l.customer_part_no), l.product_id]));
  const demand: ProdPlanData["demand"] = {};
  for (const d of latestDemand(data.schedules, data.lines)) {
    const id = link.get(d.customer_id + "|" + partKey(d.part));
    if (!id) continue;
    const m = (demand[id] ??= {});
    for (const [month, c] of d.cells) m[month] = (m[month] ?? 0) + c.qty;
  }
  return { products: products.map((p) => ({ ...p, price: p.price ?? poRate[p.id] ?? null })), demand, stock, plans, holidays };
}
