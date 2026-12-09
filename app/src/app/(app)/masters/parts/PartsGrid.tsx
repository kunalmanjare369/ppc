"use client";
import { MasterGrid } from "@/components/MasterGrid";
import type { Part } from "@/lib/engine";

type R = Part & { uom: string };
export function PartsGrid({ initial }: { initial: R[] }) {
  return (
    <MasterGrid<R>
      table="parts"
      initial={initial}
      search={(r) => `${r.code} ${r.name} ${r.supplier ?? ""}`}
      blank={() => ({ code: "", name: "", supplier: "", unit_rate: 0, pack_std: 1, safety_days_first: 15, safety_days: 6, source: "Local", lead_time_days: 0, uom: "Nos" })}
      cols={[
        { key: "code", label: "Part code", type: "text", edit: true, sticky: true, w: 120 },
        { key: "name", label: "Description", type: "text", edit: true, w: 260 },
        { key: "supplier", label: "Supplier", type: "text", edit: true, w: 220 },
        { key: "unit_rate", label: "Rate ₹", edit: true },
        { key: "uom", label: "UoM", type: "text", edit: true, w: 60 },
        { key: "pack_std", label: "Pack std", edit: true },
        { key: "safety_days_first", label: "Safety days (month 1)", edit: true },
        { key: "safety_days", label: "Safety days (later)", edit: true },
        { key: "source", label: "Source", type: "select", options: [{ value: "Local", label: "Local" }, { value: "Import", label: "Import" }, { value: "Inhouse", label: "In-house" }], edit: true },
        { key: "lead_time_days", label: "Lead time (days)", edit: true },
      ]}
    />
  );
}
