"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveRows } from "@/app/actions";
import { monthLabels, type Plan } from "@/lib/engine";

export function PlanSettingsForm({ plan }: { plan: Plan }) {
  const [p, setP] = useState(plan);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const router = useRouter();
  const months = monthLabels(p.start_month, p.working_days.length);
  const setN = (n: number) => setP({ ...p, working_days: Array.from({ length: n }, (_, i) => p.working_days[i] ?? 26) });
  return (
    <form
      className="card space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveRows("plans", [p]);
          setMsg(r.ok ? "Saved" : r.error ?? "Failed");
          router.refresh();
        });
      }}
    >
      <h2 className="font-semibold">Plan settings</h2>
      <label className="block text-sm">
        Name
        <input className="input mt-1 w-full" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} required />
      </label>
      <div className="grid grid-cols-3 gap-3">
        <label className="block text-sm">
          First month
          <input type="month" className="input mt-1 w-full" value={p.start_month.slice(0, 7)} onChange={(e) => setP({ ...p, start_month: e.target.value + "-01" })} required />
        </label>
        <label className="block text-sm">
          Horizon (months)
          <input type="number" min={1} max={12} className="input mt-1 w-full" value={p.working_days.length} onChange={(e) => setN(Math.max(1, Math.min(12, +e.target.value || 1)))} />
        </label>
        <label className="block text-sm">
          Stock as on
          <input type="date" className="input mt-1 w-full" value={p.stock_date ?? ""} onChange={(e) => setP({ ...p, stock_date: e.target.value || null })} />
        </label>
      </div>
      <div className="text-sm">
        Working days per month
        <div className="mt-1 grid grid-cols-6 gap-2">
          {months.map((m, i) => (
            <label key={m} className="text-xs text-slate-500">
              {m}
              <input
                type="number"
                min={0}
                max={31}
                className="input mt-0.5 w-full"
                value={p.working_days[i]}
                onChange={(e) => setP({ ...p, working_days: p.working_days.map((w, j) => (j === i ? +e.target.value : w)) })}
              />
            </label>
          ))}
        </div>
      </div>
      <label className="block text-sm">
        Status
        <select className="input mt-1 w-full" value={p.status} onChange={(e) => setP({ ...p, status: e.target.value })}>
          <option value="draft">Draft: still being worked</option>
          <option value="released">Released: shared with production & suppliers</option>
          <option value="archived">Archived</option>
        </select>
      </label>
      <label className="block text-sm">
        Notes (customer schedule reference, assumptions)
        <textarea className="input mt-1 w-full" rows={3} value={p.notes ?? ""} onChange={(e) => setP({ ...p, notes: e.target.value })} />
      </label>
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save settings"}</button>
        {msg && <span className="text-sm text-slate-600">{msg}</span>}
      </div>
    </form>
  );
}
