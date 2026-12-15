"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadPlan } from "@/lib/data";
import { computePlan } from "@/lib/engine";

// One save/delete path for every grid. Table names are whitelisted; RLS still
// requires a signed-in user.
const KEYS = {
  lines: "id",
  products: "id",
  parts: "id",
  bom: "product_id,part_id",
  plans: "id",
  plan_products: "plan_id,product_id",
  plan_lines: "plan_id,line_id",
  plan_parts: "plan_id,part_id",
  daily_production: "id",
  day_plans: "prod_date",
  customers: "id",
  customer_locations: "id",
  customer_parts: "customer_id,customer_part_no",
  schedules: "id",
  ship_to_parties: "id",
  fg_stock: "product_id,kind",
  stock_remarks: "code",
  prod_plans: "month",
  holidays: "day",
  line_models: "product_id,line_id",
  day_checks: "prod_date,line_id,product_id",
} as const;
export type Table = keyof typeof KEYS;

export async function saveRows(table: Table, rows: Record<string, unknown>[]) {
  if (!(table in KEYS)) throw new Error("Unknown table");
  if (!rows.length) return { ok: true };
  const sb = await createClient();
  const { error } = await sb.from(table).upsert(rows, { onConflict: KEYS[table] });
  if (error) return { ok: false, error: error.message };
  if (table === "bom") await sb.rpc("snap_bom", { ids: [...new Set(rows.map((r) => r.product_id))] }); // new BOM revision if it changed
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteRows(table: Table, match: Record<string, unknown>[]) {
  if (!(table in KEYS)) throw new Error("Unknown table");
  const sb = await createClient();
  for (const m of match) {
    const { error } = await sb.from(table).delete().match(m);
    if (error) return { ok: false, error: error.message };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Remember the customer's part number on each confirmed FG (from a pasted schedule). */
export async function rememberCustomerParts(pairs: { id: string; customer_part_no: string }[]) {
  const sb = await createClient();
  for (const p of pairs) {
    const { error } = await sb.from("products").update({ customer_part_no: p.customer_part_no }).eq("id", p.id);
    if (error) return { ok: false, error: error.message };
  }
  return { ok: true };
}

/** A delivery location with its dispatch-to companies (each with its own address). */
export async function saveLocation(
  loc: { id: string; customer_id: string; city: string; state: string | null; plant: string | null; address: string | null; gstin: string | null },
  ships: { id: string; company: string; address: string | null; gstin: string | null }[],
) {
  const sb = await createClient();
  const { error } = await sb.from("customer_locations").upsert(loc);
  if (error) return { ok: false, error: error.message };
  const keep = ships.map((s) => s.id);
  let del = sb.from("ship_to_parties").delete().eq("location_id", loc.id);
  if (keep.length) del = del.not("id", "in", `(${keep.join(",")})`);
  const { error: e2 } = await del;
  if (e2) return { ok: false, error: e2.message };
  if (ships.length) {
    const { error: e3 } = await sb.from("ship_to_parties").upsert(ships.map((s) => ({ ...s, location_id: loc.id })));
    if (e3) return { ok: false, error: e3.message };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function createPlan(form: FormData) {
  const n = Number(form.get("months") || 6);
  const start = String(form.get("start_month")) + "-01";
  const sb = await createClient();
  const { data, error } = await sb
    .from("plans")
    .insert({ name: String(form.get("name")), start_month: start, working_days: Array(n).fill(Number(form.get("wd") || 26)) })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  redirect(`/plans/${data.id}/settings`);
}

/**
 * New revision from an existing plan. The base plan's computed MRP becomes the
 * new plan's "tentative" (what suppliers were already told), so the MRP page
 * shows exactly what changed. With roll=true the horizon moves one month on.
 */
export async function copyPlan(form: FormData) {
  const baseId = String(form.get("base"));
  const roll = form.get("roll") === "on";
  const d = await loadPlan(baseId);
  if (!d) throw new Error("Plan not found");
  const r = computePlan(d);
  const shift = <T,>(a: T[]) => (roll ? [...a.slice(1), a[a.length - 1]] : [...a]);
  const [y, m] = d.plan.start_month.split("-").map(Number);
  const start = roll ? new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10) : d.plan.start_month;
  const sb = await createClient();
  const { data: plan, error } = await sb
    .from("plans")
    .insert({ ...d.plan, id: undefined, created_at: undefined, name: String(form.get("name")), start_month: start, working_days: shift(d.plan.working_days), status: "draft" })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  const id = plan.id;
  const ins = async (t: string, rows: object[]) => {
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await sb.from(t).insert(rows.slice(i, i + 500));
      if (error) throw new Error(`${t}: ${error.message}`);
    }
  };
  await ins("plan_products", d.planProducts.map((x) => ({ ...x, plan_id: id, sales: shift(x.sales) })));
  await ins("plan_lines", d.planLines.map((x) => ({ ...x, plan_id: id, shifts: shift(x.shifts) })));
  await ins(
    "plan_parts",
    r.parts
      .filter((p) => d.planParts.some((x) => x.part_id === p.part.id) || p.net.orders.some((o) => o > 0))
      .map((p) => ({ ...p.input, plan_id: id, tentative: roll ? p.net.orders.slice(1) : p.net.orders, additional_purchase: 0 })),
  );
  revalidatePath("/", "layout");
  redirect(`/plans/${id}`);
}

export async function deletePlan(form: FormData) {
  const sb = await createClient();
  await sb.from("plans").delete().eq("id", String(form.get("id")));
  revalidatePath("/", "layout");
  redirect("/plans");
}

export async function signOut() {
  const sb = await createClient();
  await sb.auth.signOut();
  redirect("/login");
}
