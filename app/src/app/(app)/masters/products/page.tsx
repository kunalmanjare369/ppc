import { createClient } from "@/lib/supabase/server";
import { ProductsGrid } from "./ProductsGrid";

export default async function Products() {
  const sb = await createClient();
  const [{ data: products }, { data: lines }, { data: bom }] = await Promise.all([
    sb.from("products").select("*").order("sort").order("code"),
    sb.from("lines").select("id,name").order("sort").order("name"),
    sb.from("bom").select("product_id").limit(50000),
  ]);
  const bomCount: Record<string, number> = {};
  (bom ?? []).forEach((b) => (bomCount[b.product_id] = (bomCount[b.product_id] ?? 0) + 1));
  return (
    <div className="space-y-3">
      <h1 className="h1">Finished goods & BOM</h1>
      <p className="muted">Each FG belongs to one assembly line (for shift and manpower load). Open the BOM to edit child parts per FG.</p>
      <ProductsGrid initial={(products ?? []).map((p) => ({ ...p, bom: bomCount[p.id] ?? 0 }))} lines={lines ?? []} />
    </div>
  );
}
