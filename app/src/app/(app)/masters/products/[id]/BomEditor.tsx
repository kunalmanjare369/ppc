"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveRows, deleteRows } from "@/app/actions";
import { fmt, toNum } from "@/components/Grid";

type PartLite = { id: string; code: string; name: string; supplier: string | null; unit_rate: number };

export function BomEditor({ productId, initial, parts }: { productId: string; initial: { part_id: string; qty: number }[]; parts: PartLite[] }) {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const byCode = new Map(parts.map((p) => [p.code.toLowerCase(), p]));
  const [rows, setRows] = useState(initial);
  const [code, setCode] = useState("");
  const [qty, setQty] = useState("1");
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  const dirty = JSON.stringify(rows) !== JSON.stringify(initial);
  const cost = rows.reduce((s, r) => s + r.qty * (byId.get(r.part_id)?.unit_rate ?? 0), 0);

  const add = () => {
    const p = byCode.get(code.trim().toLowerCase());
    if (!p) return setMsg(`Part "${code}" not found. Add it in Child parts first.`);
    if (rows.some((r) => r.part_id === p.id)) return setMsg(`${p.code} is already in this BOM.`);
    setRows([...rows, { part_id: p.id, qty: toNum(qty) || 1 }]);
    setCode("");
    setMsg("");
  };
  const save = () =>
    start(async () => {
      const removed = initial.filter((i) => !rows.some((r) => r.part_id === i.part_id));
      const d = await deleteRows("bom", removed.map((r) => ({ product_id: productId, part_id: r.part_id })));
      const s = await saveRows("bom", rows.map((r) => ({ product_id: productId, ...r })));
      setMsg(d.ok && s.ok ? "Saved" : (d.error ?? s.error ?? "Failed"));
      router.refresh();
    });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input list="parts" className="input w-64" placeholder="Child part code" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <datalist id="parts">
          {parts.map((p) => (
            <option key={p.id} value={p.code}>{p.name}</option>
          ))}
        </datalist>
        <input className="input w-20" value={qty} onChange={(e) => setQty(e.target.value)} />
        <button className="btn" onClick={add}>+ Add part</button>
        <span className="ml-auto text-sm text-slate-600">Material cost per FG: <b>₹{fmt(Math.round(cost * 100) / 100)}</b></span>
        <button className="btn-primary" disabled={!dirty || pending} onClick={save}>{pending ? "Saving…" : "Save BOM"}</button>
      </div>
      {msg && <p className="text-sm text-slate-700">{msg}</p>}
      <div className="overflow-auto rounded-2xl border border-slate-200/70 bg-white shadow-sm">
        <table className="grid-table w-full">
          <thead>
            <tr>
              <th className="text-left">Part code</th>
              <th className="text-left">Description</th>
              <th className="text-left">Supplier</th>
              <th>Qty per FG</th>
              <th>Rate ₹</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const p = byId.get(r.part_id);
              return (
                <tr key={r.part_id}>
                  <td>{p?.code}</td>
                  <td>{p?.name}</td>
                  <td>{p?.supplier}</td>
                  <td className="editable">
                    <input defaultValue={r.qty} onBlur={(e) => setRows(rows.map((x) => (x.part_id === r.part_id ? { ...x, qty: toNum(e.target.value) || x.qty } : x)))} />
                  </td>
                  <td className="num">{p?.unit_rate}</td>
                  <td>
                    <button className="text-xs text-red-700 hover:underline" onClick={() => setRows(rows.filter((x) => x.part_id !== r.part_id))}>Remove</button>
                  </td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="py-6 text-center text-slate-500">No BOM yet: this FG will not drive any material requirement.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
