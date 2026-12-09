import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BomEditor } from "./BomEditor";

export default async function ProductBom({ params }: PageProps<"/masters/products/[id]">) {
  const { id } = await params;
  const sb = await createClient();
  const { data: product } = await sb.from("products").select("*, lines(name)").eq("id", id).maybeSingle();
  if (!product) notFound();
  const [{ data: bom }, { data: parts }] = await Promise.all([
    sb.from("bom").select("part_id, qty").eq("product_id", id),
    sb.from("parts").select("id, code, name, supplier, unit_rate").order("code").limit(10000),
  ]);
  return (
    <div className="max-w-5xl space-y-3">
      <Link href="/masters/products" className="text-sm text-indigo-700">← Finished goods</Link>
      <h1 className="h1">BOM · {product.code}</h1>
      <p className="muted">
        {product.name} · {product.customer ?? "no customer"} · line {product.lines?.name ?? "not set"}
      </p>
      <BomEditor productId={id} initial={bom ?? []} parts={parts ?? []} />
    </div>
  );
}
