"use client";
// Spreadsheet-like table: sticky header + first columns, editable cells,
// paste a block straight from Excel (Ctrl+V fills right and down), arrow/Enter
// navigation. Computed columns are plain render functions.
import { useRef, type ReactNode } from "react";
import { fmt, toNum } from "@/lib/format";
export { fmt, money, lakh, toNum } from "@/lib/format";

export type Col<R> = {
  key: string; // path into the row, e.g. "sales.2"
  label: ReactNode;
  group?: string;
  edit?: boolean | ((r: R) => boolean);
  type?: "number" | "text" | "select";
  options?: { value: string; label: string }[];
  render?: (r: R, i: number) => ReactNode; // read-only display
  cls?: (r: R) => string;
  w?: number;
  sticky?: boolean;
  placeholder?: (r: R) => string;
  nullable?: boolean; // empty input saves null (e.g. "auto")
};

export function getPath(r: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o == null ? o : (o as Record<string, unknown>)[k]), r);
}
export function setPath<R>(r: R, path: string, v: unknown): R {
  const [k, ...rest] = path.split(".");
  const o = r as Record<string, unknown>;
  const val = rest.length ? setPath(o[k], rest.join("."), v) : v;
  if (Array.isArray(r)) {
    const a = [...r];
    a[Number(k)] = val;
    return a as R;
  }
  return { ...o, [k]: val } as R;
}

export function Grid<R>({
  rows,
  cols,
  rowKey,
  onEdit,
  rowCls,
  footer,
  maxH = "calc(100vh - 220px)",
}: {
  rows: R[];
  cols: Col<R>[];
  rowKey: (r: R) => string;
  onEdit?: (rowIndex: number, key: string, value: unknown) => void;
  rowCls?: (r: R) => string;
  footer?: ReactNode;
  maxH?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const editable = (c: Col<R>, r: R) => (typeof c.edit === "function" ? c.edit(r) : !!c.edit) && !!onEdit;
  const editCols = cols.map((c, i) => (c.edit ? i : -1)).filter((i) => i >= 0);

  const focus = (ri: number, ci: number) => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-cell="${ri}:${ci}"]`);
    if (el) {
      el.focus();
      if (el instanceof HTMLInputElement) el.select();
    }
  };
  const commit = (ri: number, c: Col<R>, raw: string) =>
    onEdit?.(ri, c.key, c.type === "text" || c.type === "select" ? raw : c.nullable && raw.trim() === "" ? null : toNum(raw));

  const onPaste = (e: React.ClipboardEvent, ri: number, ci: number) => {
    const text = e.clipboardData.getData("text");
    if (!/[\t\n]/.test(text.trim())) return; // single value: let the input handle it
    e.preventDefault();
    const block = text.replace(/\r/g, "").replace(/\n$/, "").split("\n").map((l) => l.split("\t"));
    const start = editCols.indexOf(ci);
    block.forEach((line, dr) =>
      line.forEach((v, dc) => {
        const c = cols[editCols[start + dc]];
        const r = rows[ri + dr];
        if (c && r && editable(c, r)) commit(ri + dr, c, v);
      }),
    );
  };
  const onKey = (e: React.KeyboardEvent, ri: number, ci: number) => {
    const k = e.key;
    if (k === "Enter" || k === "ArrowDown") {
      e.preventDefault();
      focus(ri + 1, ci);
    }
    else if (k === "ArrowUp") {
      e.preventDefault();
      focus(ri - 1, ci);
    }
    else if (k === "ArrowRight" && (e.target as HTMLInputElement).selectionEnd === (e.target as HTMLInputElement).value.length) {
      const next = editCols[editCols.indexOf(ci) + 1];
      if (next != null) {
        e.preventDefault();
        focus(ri, next);
      }
    } else if (k === "ArrowLeft" && (e.target as HTMLInputElement).selectionStart === 0) {
      const prev = editCols[editCols.indexOf(ci) - 1];
      if (prev != null) {
        e.preventDefault();
        focus(ri, prev);
      }
    }
  };

  // sticky left offsets
  const left: number[] = [];
  let acc = 0;
  cols.forEach((c, i) => {
    left[i] = acc;
    if (c.sticky) acc += c.w ?? 120;
  });
  const groups: { label: string; span: number }[] = [];
  cols.forEach((c) => {
    const g = c.group ?? "";
    if (groups.length && groups[groups.length - 1].label === g) groups[groups.length - 1].span++;
    else groups.push({ label: g, span: 1 });
  });
  const hasGroups = groups.some((g) => g.label);
  const stickyStyle = (c: Col<R>, i: number) => (c.sticky ? { left: left[i], position: "sticky" as const, zIndex: 2, minWidth: c.w, maxWidth: c.w } : { minWidth: c.w });

  return (
    <div ref={ref} className="overflow-auto rounded-2xl border border-slate-200/70 bg-white shadow-sm" style={{ maxHeight: maxH }}>
      <table className="grid-table">
        <thead>
          {hasGroups && (
            <tr>
              {groups.map((g, i) => (
                <th key={i} colSpan={g.span} className={g.label ? "grp" : "grp empty"}>
                  {g.label}
                </th>
              ))}
            </tr>
          )}
          <tr>
            {cols.map((c, i) => (
              <th key={c.key + i} style={{ ...stickyStyle(c, i), zIndex: c.sticky ? 4 : 3 }} className={c.sticky ? "sticky-col" : ""}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={rowKey(r)} className={rowCls?.(r)}>
              {cols.map((c, ci) => {
                const v = getPath(r, c.key);
                const cls = `${c.sticky ? "sticky-col" : ""} ${c.cls?.(r) ?? ""} ${c.type === "text" || c.type === "select" || c.render ? "" : "num"}`;
                if (!editable(c, r))
                  return (
                    <td key={ci} style={stickyStyle(c, ci)} className={cls}>
                      {c.render ? c.render(r, ri) : fmt(v)}
                    </td>
                  );
                return (
                  <td key={ci} style={stickyStyle(c, ci)} className={`${cls} editable`}>
                    {c.type === "select" ? (
                      <select data-cell={`${ri}:${ci}`} value={(v as string) ?? ""} onChange={(e) => commit(ri, c, e.target.value)} onKeyDown={(e) => onKey(e, ri, ci)}>
                        <option value="">—</option>
                        {c.options?.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        data-cell={`${ri}:${ci}`}
                        size={4}
                        // keyed on value so external changes (paste) show up; edits commit on blur
                        key={String(v ?? "")}
                        defaultValue={v == null ? "" : String(v)}
                        placeholder={c.placeholder?.(r)}
                        inputMode={c.type === "text" ? "text" : "decimal"}
                        onBlur={(e) => e.target.value !== (v == null ? "" : String(v)) && commit(ri, c, e.target.value)}
                        onKeyDown={(e) => onKey(e, ri, ci)}
                        onPaste={(e) => onPaste(e, ri, ci)}
                      />
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
        {footer && <tfoot>{footer}</tfoot>}
      </table>
    </div>
  );
}

