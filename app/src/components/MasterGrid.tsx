"use client";
import { useState } from "react";
import { Grid, type Col } from "@/components/Grid";
import { useEditable, SaveBar } from "@/components/useEditable";
import type { Table } from "@/app/actions";

/** Editable master table: add rows, edit inline, delete, save. Rows need an `id`. */
export function MasterGrid<R extends { id: string }>({
  table,
  initial,
  cols,
  blank,
  search,
  toDb = (r) => r as unknown as Record<string, unknown>,
}: {
  table: Table;
  initial: R[];
  cols: Col<R>[];
  blank: () => Omit<R, "id">;
  search: (r: R) => string;
  toDb?: (r: R) => Record<string, unknown>;
}) {
  const ed = useEditable(initial, (r) => r.id);
  const [q, setQ] = useState("");
  const rows = ed.rows.filter((r) => !q || search(r).toLowerCase().includes(q.toLowerCase()));
  const all: Col<R>[] = [
    ...cols,
    {
      key: "_del",
      label: "",
      type: "text",
      render: (r) => (
        <button className="text-xs text-red-700 hover:underline" onClick={() => ed.remove(table, r, { id: r.id })}>
          Delete
        </button>
      ),
    },
  ];
  return (
    <div>
      <SaveBar dirty={ed.dirty.size} pending={ed.pending} msg={ed.msg} onSave={() => ed.save(table, toDb)}>
        <input className="input w-64" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        <button
          className="btn"
          onClick={() => {
            setQ("");
            ed.add({ ...blank(), id: crypto.randomUUID() } as R);
          }}
        >
          + Add row
        </button>
        <span className="muted">{rows.length} rows</span>
      </SaveBar>
      <Grid rows={rows} cols={all} rowKey={(r) => r.id} onEdit={(ri, k, v) => ed.edit(ed.rows.findIndex((x) => x.id === rows[ri].id), k, v)} />
    </div>
  );
}
