import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BomEditor } from "./BomEditor";

export default async function ProductBom({ params }: PageProps<"/masters/products/[id]">) {
  const { id } = await params;
  const sb = await createClient();
  const { data: product } = await sb.from("products").select("*, lines(name)").eq("id", id).maybeSingle();
  if (!product) notFound();
  const [{ data: bom }, { data: revs }, { data: parts }] = await Promise.all([
    sb.from("bom").select("part_id, qty").eq("product_id", id),
    sb.from("bom_revisions").select("rev, lines, created_at").eq("product_id", id).order("rev", { ascending: false }),
    sb.from("parts").select("id, code, name, supplier, unit_rate").order("code").limit(10000),
  ]);
  const code = new Map((parts ?? []).map((p) => [p.id as string, p.code as string]));
  return (
    <div className="max-w-5xl space-y-3">
      <Link href="/masters/products" className="text-sm text-brand-700">← Finished goods</Link>
      <h1 className="h1">BOM · {product.code}</h1>
      <p className="muted">
        {product.name} · {product.customer ?? "no customer"} · line {product.lines?.name ?? "not set"}
      </p>
      <BomEditor productId={id} initial={bom ?? []} parts={parts ?? []} />
      {(revs ?? []).length > 0 && (
        <div className="card p-4">
          <h2 className="mb-2 font-semibold text-slate-900">BOM revisions</h2>
          <ul className="space-y-1.5 text-sm">
            {(revs ?? []).map((r, i, all) => {
              // what changed against the revision before
              const prev: Record<string, number> = all[i + 1]?.lines ?? {};
              const cur: Record<string, number> = r.lines;
              const name = (pid: string) => code.get(pid) ?? "(deleted part)";
              const ch = [
                ...Object.keys(cur).filter((k) => !(k in prev)).map((k) => `+ ${name(k)} × ${cur[k]}`),
                ...Object.keys(prev).filter((k) => !(k in cur)).map((k) => `− ${name(k)}`),
                ...Object.keys(cur).filter((k) => k in prev && Number(prev[k]) !== Number(cur[k])).map((k) => `${name(k)} ${prev[k]} → ${cur[k]}`),
              ];
              return (
                <li key={r.rev} className="flex flex-wrap gap-x-3">
                  <span className="w-16 font-mono font-semibold">Rev {String(r.rev).padStart(2, "0")}</span>
                  <span className="w-24 text-slate-500">{new Date(r.created_at).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata" }).replace(/\//g, ".")}</span>
                  <span className="text-slate-700">{i === all.length - 1 ? `${Object.keys(cur).length} parts (first BOM)` : ch.join(" · ") || "no change"}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
