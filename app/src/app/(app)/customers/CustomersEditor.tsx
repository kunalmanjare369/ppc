"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveRows, deleteRows } from "@/app/actions";
import { INDIA_CITIES, stateOf } from "@/lib/india";
import { locationName, shipTos, type CustLocation, type Customer } from "@/lib/demand";
import type { DemandData } from "@/lib/data";

export type LocDraft = Omit<CustLocation, "id" | "customer_id">;
export const blankLoc = (): LocDraft => ({ city: "", state: null, plant: "", ship_to: "", address: "", gstin: "" });

/** City (searchable across India), sub-location, dispatch-to company, address. */
export function LocationForm({ value, onChange }: { value: LocDraft; onChange: (v: LocDraft) => void }) {
  const set = (k: keyof LocDraft, v: string) => onChange({ ...value, [k]: v, ...(k === "city" ? { state: stateOf(v) ?? value.state } : {}) });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-1 text-xs font-medium text-slate-600">
        City / location *
        <input className="input w-full" list="india-cities" placeholder="Search: Pune, Chennai, Sanand…" value={value.city} onChange={(e) => set("city", e.target.value)} />
        <datalist id="india-cities">
          {INDIA_CITIES.map((c) => (
            <option key={c.city} value={c.city}>{c.state}</option>
          ))}
        </datalist>
      </label>
      <label className="space-y-1 text-xs font-medium text-slate-600">
        State
        <input className="input w-full" value={value.state ?? ""} onChange={(e) => set("state", e.target.value)} />
      </label>
      <label className="space-y-1 text-xs font-medium text-slate-600">
        Plant / sub-location
        <input className="input w-full" placeholder="Chakan Plant 2, Bhiwadi WH…" value={value.plant ?? ""} onChange={(e) => set("plant", e.target.value)} />
      </label>
      <div className="space-y-1 text-xs font-medium text-slate-600">
        Dispatch to (companies), if not the customer
        <ShipToInput value={value.ship_to} onChange={(v) => set("ship_to", v)} />
      </div>
      <label className="space-y-1 text-xs font-medium text-slate-600 sm:col-span-2">
        Full delivery address
        <textarea className="input w-full" rows={2} value={value.address ?? ""} onChange={(e) => set("address", e.target.value)} />
      </label>
      <label className="space-y-1 text-xs font-medium text-slate-600">
        GSTIN
        <input className="input w-full" value={value.gstin ?? ""} onChange={(e) => set("gstin", e.target.value.toUpperCase())} />
      </label>
    </div>
  );
}

/** Add dispatch-to companies one by one; each shows as a tag with ×. */
function ShipToInput({ value, onChange }: { value: string | null; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState("");
  const list = shipTos(value);
  const add = () => {
    const name = draft.trim();
    if (name && !list.some((x) => x.toLowerCase() === name.toLowerCase())) onChange([...list, name].join("; "));
    setDraft("");
  };
  return (
    <div className="space-y-2">
      {list.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {list.map((x, i) => (
            <span key={x} className="inline-flex items-center gap-1 rounded-full bg-violet-50 py-1 pl-3 pr-1 text-xs font-medium text-violet-800 ring-1 ring-violet-200">
              <span className="text-violet-400">{i + 1}.</span> {x}
              <button type="button" className="grid h-5 w-5 place-items-center rounded-full text-violet-500 hover:bg-violet-200 hover:text-violet-900" title={`Remove ${x}`} onClick={() => onChange(list.filter((y) => y !== x).join("; "))}>×</button>
            </span>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <input
          className="input min-w-0 flex-1"
          placeholder={list.length ? "Add another company…" : "e.g. Lear Seating — Mahindra pays, we ship to Lear"}
          value={draft}
          onChange={(e) => setDraft(e.target.value.replace(/;/g, ","))}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
          onBlur={add}
        />
        <button type="button" className="btn shrink-0" disabled={!draft.trim()} onClick={add}>+ Add</button>
      </div>
    </div>
  );
}

export function LocationCard({ l, customer }: { l: CustLocation; customer?: string }) {
  return (
    <div className="text-sm">
      <div className="font-semibold text-slate-900">{locationName(l)}</div>
      <div className="text-xs text-slate-500">{[l.state, l.gstin && "GSTIN " + l.gstin].filter(Boolean).join(" · ")}</div>
      {shipTos(l.ship_to).length > 0 && (
        <div className="mt-1 flex flex-wrap items-center gap-1 text-xs">
          <span className="text-slate-500">Ship to</span>
          {shipTos(l.ship_to).map((x) => <span key={x} className="chip bg-violet-50 text-violet-700">{x}</span>)}
          {customer && <span className="text-slate-500">· billed to {customer}</span>}
        </div>
      )}
      {l.address && <div className="mt-1 whitespace-pre-line text-xs text-slate-600">{l.address}</div>}
    </div>
  );
}

export function CustomersEditor({ data, initial }: { data: DemandData; initial?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const [selId, setSel] = useState(initial ?? data.customers[0]?.id ?? "");
  const [newName, setNewName] = useState("");
  const [edit, setEdit] = useState<Customer | null>(null);
  const [loc, setLoc] = useState<{ id: string | null; v: LocDraft } | null>(null);
  const cust = data.customers.find((c) => c.id === selId);
  const c = edit?.id === selId ? edit : cust;
  const locs = data.locations.filter((l) => l.customer_id === selId);
  const links = data.links.filter((l) => l.customer_id === selId).sort((a, b) => a.customer_part_no.localeCompare(b.customer_part_no));
  const fg = new Map(data.products.map((p) => [p.id, p]));

  const run = (f: () => Promise<{ ok: boolean; error?: string }>, done?: () => void) =>
    start(async () => {
      const r = await f();
      setMsg(r.ok ? "Saved." : "Error: " + r.error);
      if (r.ok) {
        done?.();
        router.refresh();
      }
    });

  const addCustomer = () => {
    const name = newName.trim();
    if (!name) return;
    const id = crypto.randomUUID();
    run(() => saveRows("customers", [{ id, name }]), () => {
      setNewName("");
      setSel(id);
    });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <div className="card space-y-3 p-3">
        <div className="flex gap-2">
          <input className="input min-w-0 flex-1" placeholder="New customer name" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addCustomer()} />
          <button className="btn-primary" disabled={pending || !newName.trim()} onClick={addCustomer}>Add</button>
        </div>
        <div className="flex max-h-[60vh] flex-col gap-0.5 overflow-y-auto">
          {data.customers.map((x) => (
            <button key={x.id} onClick={() => { setSel(x.id); setLoc(null); setEdit(null); }} className={`flex items-center justify-between rounded-xl px-3 py-2 text-left text-sm ${x.id === selId ? "bg-brand-800 text-white" : "hover:bg-slate-100"}`}>
              <span className="truncate font-medium">{x.name}</span>
              <span className={`text-xs ${x.id === selId ? "text-white/70" : "text-slate-400"}`}>{data.locations.filter((l) => l.customer_id === x.id).length} loc</span>
            </button>
          ))}
          {!data.customers.length && <p className="muted p-2">No customers yet. Add the first one above.</p>}
        </div>
      </div>

      {c ? (
        <div className="space-y-4">
          <div className="card space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-medium text-slate-600">
                Customer name (gives PO, pays)
                <input className="input w-full" value={c.name} onChange={(e) => setEdit({ ...c, name: e.target.value })} />
              </label>
              <label className="space-y-1 text-xs font-medium text-slate-600">
                Their mail domains (to recognise their mails)
                <input className="input w-full" placeholder="tmseating.com, lear.com" value={c.mail_domains ?? ""} onChange={(e) => setEdit({ ...c, mail_domains: e.target.value })} />
              </label>
              <label className="space-y-1 text-xs font-medium text-slate-600 sm:col-span-2">
                Notes
                <input className="input w-full" value={c.notes ?? ""} onChange={(e) => setEdit({ ...c, notes: e.target.value })} />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button className="btn-primary" disabled={pending || edit?.id !== selId} onClick={() => run(() => saveRows("customers", [{ id: c.id, name: c.name.trim(), mail_domains: c.mail_domains, notes: c.notes }]), () => setEdit(null))}>Save customer</button>
              <button
                className="btn-danger"
                disabled={pending}
                onClick={() => confirm(`Delete ${c.name} with its ${locs.length} locations, part links and all its uploaded schedules?`) && run(() => deleteRows("customers", [{ id: c.id }]), () => setSel(""))}
              >
                Delete customer
              </button>
              {msg && <span className="text-sm text-slate-500">{msg}</span>}
            </div>
          </div>

          <div className="card space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-slate-900">Delivery locations <span className="text-slate-400">({locs.length})</span></h2>
              <button className="btn" onClick={() => setLoc({ id: null, v: blankLoc() })}>+ Add location</button>
            </div>
            {loc && (
              <div className="space-y-3 rounded-2xl border border-brand-200 bg-brand-50/40 p-4">
                <LocationForm value={loc.v} onChange={(v) => setLoc({ ...loc, v })} />
                <div className="flex gap-2">
                  <button
                    className="btn-primary"
                    disabled={pending || !loc.v.city.trim()}
                    onClick={() => run(() => saveRows("customer_locations", [{ ...loc.v, city: loc.v.city.trim(), id: loc.id ?? crypto.randomUUID(), customer_id: c.id }]), () => setLoc(null))}
                  >
                    Save location
                  </button>
                  <button className="btn" onClick={() => setLoc(null)}>Cancel</button>
                </div>
              </div>
            )}
            <div className="grid gap-3 md:grid-cols-2">
              {locs.map((l) => (
                <div key={l.id} className="flex justify-between gap-3 rounded-2xl border border-slate-200 p-3">
                  <LocationCard l={l} customer={c.name} />
                  <div className="flex shrink-0 flex-col gap-1">
                    <button className="btn px-2 py-1 text-xs" onClick={() => setLoc({ id: l.id, v: { city: l.city, state: l.state, plant: l.plant, ship_to: l.ship_to, address: l.address, gstin: l.gstin } })}>Edit</button>
                    <button className="btn-danger px-2 py-1 text-xs" onClick={() => confirm(`Delete ${locationName(l)} and its requirements?`) && run(() => deleteRows("customer_locations", [{ id: l.id }]))}>Delete</button>
                  </div>
                </div>
              ))}
              {!locs.length && !loc && <p className="muted">No locations yet. Add each plant / warehouse you deliver to.</p>}
            </div>
          </div>

          <div className="card space-y-3">
            <h2 className="font-semibold text-slate-900">Their part no. = our FG <span className="text-slate-400">({links.length})</span></h2>
            <p className="muted -mt-2">Filled automatically when you upload a schedule. Parts with no FG are new: R&amp;D must create the part number.</p>
            <div className="max-h-[50vh] overflow-auto rounded-xl border border-slate-200">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                  <tr><th className="p-2">Their part no.</th><th className="p-2">Description</th><th className="p-2">Our FG</th><th className="p-2" /></tr>
                </thead>
                <tbody>
                  {links.map((l) => (
                    <tr key={l.customer_part_no} className="border-t border-slate-100">
                      <td className="p-2 font-mono text-xs">{l.customer_part_no}</td>
                      <td className="p-2 text-xs text-slate-600">{l.description}</td>
                      <td className="p-2">
                        <select className="input w-full py-1 text-xs" value={l.product_id ?? ""} onChange={(e) => run(() => saveRows("customer_parts", [{ ...l, product_id: e.target.value || null }]))}>
                          <option value="">— New part (not in system) —</option>
                          {data.products.map((p) => (
                            <option key={p.id} value={p.id}>{p.code} · {p.name}</option>
                          ))}
                        </select>
                        {!l.product_id && <span className="chip mt-1 bg-rose-50 text-rose-700">Tell R&amp;D</span>}
                        {l.product_id && !fg.has(l.product_id) && <span className="chip mt-1 bg-amber-50 text-amber-700">FG inactive</span>}
                      </td>
                      <td className="p-2 text-right">
                        <button className="text-xs text-red-600 hover:underline" onClick={() => run(() => deleteRows("customer_parts", [{ customer_id: l.customer_id, customer_part_no: l.customer_part_no }]))}>Remove</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!links.length && <p className="muted p-3">None yet.</p>}
            </div>
          </div>
        </div>
      ) : (
        <div className="card muted">Add or choose a customer.</div>
      )}
    </div>
  );
}
