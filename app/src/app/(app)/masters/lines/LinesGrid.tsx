"use client";
import { MasterGrid } from "@/components/MasterGrid";
import type { Line } from "@/lib/engine";

type R = Line & { sort: number; work_hours: number; efficiency_pct: number };
const theo = (r: R) => (r.cycle_time_sec ? Math.floor((r.work_hours * 36 * r.efficiency_pct) / r.cycle_time_sec) : null);
export function LinesGrid({ initial }: { initial: R[] }) {
  return (
    <MasterGrid<R>
      table="lines"
      initial={initial}
      search={(r) => r.name}
      blank={() => ({ name: "New line", per_shift_capacity: 0, man_per_shift: 0, cycle_time_sec: null, shift_minutes: 378, work_hours: 7, efficiency_pct: 90, sort: initial.length })}
      cols={[
        { key: "name", label: "Line name", type: "text", edit: true, w: 180 },
        { key: "per_shift_capacity", label: "Capacity / shift (pcs)", edit: true },
        { key: "man_per_shift", label: "Men / shift", edit: true },
        { key: "cycle_time_sec", label: "Cycle time (sec)", edit: true, nullable: true },
        { key: "work_hours", label: "Work hours / shift", edit: true },
        { key: "efficiency_pct", label: "Efficiency %", edit: true },
        {
          key: "theo",
          label: "Theoretical / shift",
          render: (r) => theo(r) ?? "–",
          cls: (r) => (theo(r) != null && r.per_shift_capacity > theo(r)! ? "bad-bg" : ""),
        },
        { key: "sort", label: "Order", edit: true },
      ]}
    />
  );
}
