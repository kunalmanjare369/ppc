import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { PlanData, Plan } from "@/lib/engine";

async function all<T>(q: PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function listPlans() {
  const sb = await createClient();
  return all<Plan & { created_at: string }>(sb.from("plans").select("*").order("start_month", { ascending: false }).order("created_at", { ascending: false }));
}

export async function latestPlanId(): Promise<string | null> {
  return (await listPlans())[0]?.id ?? null;
}

export async function loadPlan(id: string): Promise<PlanData | null> {
  const sb = await createClient();
  const { data: plan } = await sb.from("plans").select("*").eq("id", id).maybeSingle();
  if (!plan) return null;
  const [lines, products, parts, bom, planProducts, planLines, planParts] = await Promise.all([
    all(sb.from("lines").select("*").order("sort").order("name")),
    all(sb.from("products").select("*").eq("active", true).order("sort").order("code")),
    all(sb.from("parts").select("*").order("code").limit(10000)),
    all(sb.from("bom").select("*").limit(50000)),
    all(sb.from("plan_products").select("*").eq("plan_id", id).limit(10000)),
    all(sb.from("plan_lines").select("*").eq("plan_id", id)),
    all(sb.from("plan_parts").select("*").eq("plan_id", id).limit(10000)),
  ]);
  return { plan, lines, products, parts, bom, planProducts, planLines, planParts } as PlanData;
}

export async function loadMasters() {
  const sb = await createClient();
  const [lines, products, parts] = await Promise.all([
    all<{ id: string; name: string }>(sb.from("lines").select("*").order("sort").order("name")),
    all<{ id: string; code: string; name: string; line_id: string | null }>(sb.from("products").select("*").order("sort").order("code")),
    all<{ id: string; code: string; name: string }>(sb.from("parts").select("*").order("code").limit(10000)),
  ]);
  return { lines, products, parts };
}
