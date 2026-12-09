"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveRows, deleteRows } from "@/app/actions";
import { fmt, toNum } from "@/components/Grid";

type Entry = { id: string; shift: string; line_id: string | null; product_id: string; actual_qty: number; rejected_qty: number; downtime_min: number; reason: string | null };

export function DailyEntryForm({
  date,
  lines,
  products,
  rows,
}: {
  date: string;
  lines: { id: string; name: string }[];
  products: { id: string; code: string; name: string; line_id: string | null }[];
  rows: Entry[];
}) {
  const [line, setLine] = useState("");
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  const pName = new Map(products.map((p) => [p.id, p.code]));
  const lName = new Map(lines.map((l) => [l.id, l.name]));
  const choices = line ? products.filter((p) => p.line_id === line) : products;

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const product_id = String(f.get("product"));
    if (!product_id) return setErr("Choose an FG");
    start(async () => {
      const res = await saveRows("daily_production", [
        {
          id: crypto.randomUUID(),
          prod_date: date,
          shift: String(f.get("shift")),
          line_id: line || products.find((p) => p.id === product_id)?.line_id || null,
          product_id,
          actual_qty: toNum(String(f.get("actual"))),
          rejected_qty: toNum(String(f.get("rejected"))),
          downtime_min: toNum(String(f.get("downtime"))),
          reason: String(f.get("reason") || "") || null,
        },
      ]);
      if (!res.ok) return setErr(res.error ?? "Failed");
      setErr("");
      (form.elements.namedItem("actual") as HTMLInputElement).value = "";
      (form.elements.namedItem("rejected") as HTMLInputElement).value = "";
      (form.elements.namedItem("downtime") as HTMLInputElement).value = "";
      (form.elements.namedItem("reason") as HTMLInputElement).value = "";
      router.refresh();
    });
  }

  return (
    <section className="card space-y-3">
      <h2 className="font-semibold">Entries for {date}</h2>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2 text-sm">
        <label>Line<select className="input mt-1 block" value={line} onChange={(e) => setLine(e.target.value)}><option value="">All lines</option>{lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        <label>FG<select name="product" className="input mt-1 block w-64"><option value="">Choose…</option>{choices.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}</select></label>
        <label>Shift<select name="shift" className="input mt-1 block"><option>A</option><option>B</option><option>C</option><option>G</option></select></label>
        <label>OK qty<input name="actual" required inputMode="numeric" className="input mt-1 block w-24" /></label>
        <label>Rejected<input name="rejected" inputMode="numeric" className="input mt-1 block w-20" /></label>
        <label>Downtime min<input name="downtime" inputMode="numeric" className="input mt-1 block w-24" /></label>
        <label>Reason / remark<input name="reason" className="input mt-1 block w-56" placeholder="e.g. material short, breakdown" /></label>
        <button className="btn-primary" disabled={pending}>{pending ? "Adding…" : "Add"}</button>
      </form>
      {err && <p className="text-sm text-red-700">{err}</p>}
      {rows.length > 0 && (
        <table className="grid-table w-full">
          <thead>
            <tr><th className="text-left">Shift</th><th className="text-left">Line</th><th className="text-left">FG</th><th>OK</th><th>Rejected</th><th>Downtime</th><th className="text-left">Remark</th><th /></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.shift}</td>
                <td>{lName.get(r.line_id ?? "") ?? "–"}</td>
                <td>{pName.get(r.product_id)}</td>
                <td className="num">{fmt(r.actual_qty)}</td>
                <td className="num">{fmt(r.rejected_qty)}</td>
                <td className="num">{fmt(r.downtime_min)}</td>
                <td>{r.reason}</td>
                <td>
                  <button className="text-xs text-red-700 hover:underline" onClick={() => start(async () => { if (confirm("Delete this entry?")) { await deleteRows("daily_production", [{ id: r.id }]); router.refresh(); } })}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
