import type { createClient } from "@/lib/supabase/server";

/** The latest customer PO rate of each FG (product_id → rate): its price when none is typed in FG stock. */
export async function poRates(sb: Awaited<ReturnType<typeof createClient>>) {
  const [{ data: links }, { data: pos }] = await Promise.all([
    sb.from("customer_parts").select("customer_id, customer_part_no, product_id").not("product_id", "is", null).limit(10000),
    sb.from("customer_pos").select("customer_id, customer_part_no, rate").not("rate", "is", null).order("created_at", { ascending: false }).limit(10000),
  ]);
  const rate = new Map<string, number>();
  for (const po of pos ?? []) if (!rate.has(po.customer_id + "|" + po.customer_part_no)) rate.set(po.customer_id + "|" + po.customer_part_no, Number(po.rate));
  const out: Record<string, number> = {};
  for (const l of links ?? []) {
    const r = rate.get(l.customer_id + "|" + l.customer_part_no);
    if (r != null && !(l.product_id! in out)) out[l.product_id!] = r;
  }
  return out;
}
