"use client";
import { MasterGrid } from "@/components/MasterGrid";
import type { Line } from "@/lib/engine";

type R = Line & { sort: number };
export function LinesGrid({ initial }: { initial: R[] }) {
  return (
    <MasterGrid<R>
      table="lines"
      initial={initial}
      search={(r) => r.name}
      blank={() => ({ name: "New line", per_shift_capacity: 0, man_per_shift: 0, cycle_time_sec: null, shift_minutes: 378, sort: initial.length })}
      cols={[
        { key: "name", label: "Line name", type: "text", edit: true, w: 180 },
        { key: "per_shift_capacity", label: "Capacity / shift (pcs)", edit: true },
        { key: "man_per_shift", label: "Men / shift", edit: true },
        { key: "cycle_time_sec", label: "Cycle time (sec)", edit: true, nullable: true },
        { key: "shift_minutes", label: "Net minutes / shift", edit: true },
        {
          key: "theo",
          label: "Theoretical / shift",
          render: (r) => (r.cycle_time_sec ? Math.floor((r.shift_minutes * 60) / r.cycle_time_sec) : "–"),
          cls: (r) => (r.cycle_time_sec && r.per_shift_capacity > (r.shift_minutes * 60) / r.cycle_time_sec ? "bad-bg" : ""),
        },
        { key: "sort", label: "Order", edit: true },
      ]}
    />
  );
}
