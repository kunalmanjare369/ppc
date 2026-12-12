"use client";
import Link from "next/link";
import { MasterGrid } from "@/components/MasterGrid";
import type { Product } from "@/lib/engine";

type R = Product & { active: boolean; sort: number; bom: number };
export function ProductsGrid({ initial, lines }: { initial: R[]; lines: { id: string; name: string }[] }) {
  return (
    <MasterGrid<R>
      table="products"
      initial={initial}
      search={(r) => `${r.code} ${r.name} ${r.customer ?? ""}`}
      toDb={(r) => ({ id: r.id, code: r.code, name: r.name, customer: r.customer, line_id: r.line_id || null, safety_days: r.safety_days, pack_size: Number(r.pack_size) > 0 ? Number(r.pack_size) : 1, active: String(r.active) !== "false", sort: r.sort })}
      blank={() => ({ code: "", name: "", customer: "", line_id: null, safety_days: 10, pack_size: 1, active: true, sort: initial.length, bom: 0 })}
      cols={[
        { key: "customer", label: "Customer", type: "text", edit: true, w: 100 },
        { key: "code", label: "FG code", type: "text", edit: true, w: 170 },
        { key: "name", label: "Description", type: "text", edit: true, w: 300 },
        { key: "customer_part_no", label: "Customer part no.", type: "text", edit: true, w: 130 },
        { key: "line_id", label: "Assembly line", type: "select", edit: true, options: lines.map((l) => ({ value: l.id, label: l.name })), cls: (r) => (r.line_id ? "" : "warn-bg") },
        { key: "safety_days", label: "Safety days", edit: true },
        { key: "pack_size", label: "Pack / batch", edit: true, w: 70 },
        { key: "active", label: "Active", type: "select", edit: true, options: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }] },
        {
          key: "bom",
          label: "BOM",
          type: "text",
          render: (r) => (
            <Link href={`/masters/products/${r.id}`} className={r.bom ? "text-brand-700 hover:underline" : "text-red-700 hover:underline"}>
              {r.bom ? `${r.bom} parts` : "No BOM – add"}
            </Link>
          ),
        },
      ]}
    />
  );
}
