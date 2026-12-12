import "server-only";
import type { createClient } from "@/lib/supabase/server";

export type BomIn = { code: string; name: string; make: string; unit: string; qty: number };

/** The FG's whole BOM: child parts missing from Child parts are added, the old BOM is replaced. */
export async function writeBom(sb: Awaited<ReturnType<typeof createClient>>, id: string, lines: BomIn[]) {
  const codes = [...new Set(lines.map((l) => l.code))];
  const { data: have, error: e2 } = await sb.from("parts").select("id, code").in("code", codes);
  if (e2) return { ok: false as const, error: e2.message };
  const partId = new Map((have ?? []).map((p) => [p.code, p.id as string]));
  const add = lines.filter((l, i, a) => !partId.has(l.code) && a.findIndex((y) => y.code === l.code) === i)
    .map((l) => ({ id: crypto.randomUUID(), code: l.code, name: l.name || l.code, supplier: l.make || null, uom: l.unit || "Nos" }));
  if (add.length) {
    const { error } = await sb.from("parts").insert(add);
    if (error) return { ok: false as const, error: error.message };
    add.forEach((p) => partId.set(p.code, p.id));
  }
  const { error: e3 } = await sb.from("bom").delete().eq("product_id", id);
  if (e3) return { ok: false as const, error: e3.message };
  const qty = new Map<string, number>();
  lines.forEach((l) => qty.set(l.code, (qty.get(l.code) ?? 0) + l.qty));
  if (qty.size) {
    const { error } = await sb.from("bom").insert([...qty].map(([code, q]) => ({ product_id: id, part_id: partId.get(code)!, qty: q })));
    if (error) return { ok: false as const, error: error.message };
  }
  await sb.rpc("snap_bom", { ids: [id] }); // new BOM revision if it changed
  return { ok: true as const, newParts: add.length, bomLines: qty.size };
}

