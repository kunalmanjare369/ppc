"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveRows, deleteRows, type Table } from "@/app/actions";
import { setPath } from "./Grid";

/** Local editable copy of rows + dirty tracking + save through the generic action. */
export function useEditable<R>(initial: R[], key: (r: R) => string) {
  const [rows, setRows] = useState(initial);
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const router = useRouter();

  useEffect(() => {
    if (!dirty.size) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty.size]);

  const edit = (ri: number, path: string, v: unknown) => {
    setRows((rs) => rs.map((r, i) => (i === ri ? setPath(r, path, v) : r)));
    setDirty((d) => new Set(d).add(key(rows[ri])));
  };
  /** Bulk change by row key (e.g. a stock file); marks those rows unsaved. */
  const patch = (changes: Map<string, Partial<R>>) => {
    setRows((rs) => rs.map((r) => (changes.has(key(r)) ? { ...r, ...changes.get(key(r)) } : r)));
    setDirty((d) => new Set([...d, ...changes.keys()]));
  };
  const add = (r: R) => {
    setRows((rs) => [...rs, r]);
    setDirty((d) => new Set(d).add(key(r)));
  };
  const save = (table: Table, toDb: (r: R) => Record<string, unknown>) =>
    start(async () => {
      const res = await saveRows(table, rows.filter((r) => dirty.has(key(r))).map(toDb));
      setMsg(res.ok ? { ok: true, text: "Saved" } : { ok: false, text: res.error ?? "Save failed" });
      if (res.ok) {
        setDirty(new Set());
        router.refresh();
      }
    });
  const remove = (table: Table, r: R, match: Record<string, unknown>) =>
    start(async () => {
      if (!confirm("Delete this row? This cannot be undone.")) return;
      const res = await deleteRows(table, [match]);
      if (!res.ok) return setMsg({ ok: false, text: res.error ?? "Delete failed" });
      setRows((rs) => rs.filter((x) => key(x) !== key(r)));
      router.refresh();
    });
  return { rows, setRows, edit, patch, add, dirty, save, remove, pending, msg };
}

export function SaveBar({ dirty, pending, msg, onSave, children }: { dirty: number; pending: boolean; msg: { ok: boolean; text: string } | null; onSave: () => void; children?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-3">
      {children}
      <div className="ml-auto flex items-center gap-3">
        {msg && !dirty && <span className={msg.ok ? "text-sm text-emerald-700" : "text-sm text-red-700"}>{msg.text}</span>}
        {dirty > 0 && <span className="text-sm text-amber-700">{dirty} unsaved row{dirty > 1 ? "s" : ""}</span>}
        <button className="btn-primary" disabled={!dirty || pending} onClick={onSave}>
          {pending ? "Saving…" : "Save changes"}
        </button>
      </div>
    </div>
  );
}
