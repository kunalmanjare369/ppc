"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveRows, deleteRows, saveLocation } from "@/app/actions";
import { INDIA_CITIES, stateOf } from "@/lib/india";
import { locationName, type CustLocation, type Customer, type ShipTo } from "@/lib/demand";
import type { DemandData } from "@/lib/data";

export type ShipDraft = { id: string; company: string; address: string; gstin: string };
export type LocDraft = Omit<CustLocation, "id" | "customer_id"> & { ships: ShipDraft[] };
export const blankLoc = (): LocDraft => ({ city: "", state: null, plant: "", address: "", gstin: "", ships: [] });
export const locDraftOf = (l: CustLocation, all: ShipTo[]): LocDraft => ({
  city: l.city, state: l.state, plant: l.plant, address: l.address, gstin: l.gstin,
  ships: all.filter((s) => s.location_id === l.id).map((s) => ({ id: s.id, company: s.company, address: s.address ?? "", gstin: s.gstin ?? "" })),
});
/** Saves the location and its dispatch-to companies; returns the location id. */
export async function storeLocation(id: string | null, customer_id: string, v: LocDraft) {
  const lid = id ?? crypto.randomUUID();
  const { ships, ...loc } = v;
  const r = await saveLocation({ ...loc, city: loc.city.trim(), id: lid, customer_id }, ships.map((s) => ({ id: s.id, company: s.company.trim(), address: s.address.trim() || null, gstin: s.gstin.trim() || null })));
  return { ...r, id: lid };
}

/** City (searchable across India), sub-location, address, then the dispatch-to companies. */
export function LocationForm({ value, onChange }: { value: LocDraft; onChange: (v: LocDraft) => void }) {
  const set = (k: keyof LocDraft, v: string) => onChange({ ...value, [k]: v, ...(k === "city" ? { state: stateOf(v) ?? value.state } : {}) });
  return (
    <div className="space-y-4">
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
        <label className="space-y-1 text-xs font-medium text-slate-600">
          GSTIN
          <input className="input w-full" value={value.gstin ?? ""} onChange={(e) => set("gstin", e.target.value.toUpperCase())} />
        </label>
        <label className="space-y-1 text-xs font-medium text-slate-600 sm:col-span-2">
          Plant delivery address
          <textarea className="input w-full" rows={2} value={value.address ?? ""} onChange={(e) => set("address", e.target.value)} />
        </label>
      </div>
      <ShipToEditor ships={value.ships} onChange={(ships) => onChange({ ...value, ships })} />
    </div>
  );
}

/** Dispatch-to companies, added one by one, each with its own address and GSTIN. */
function ShipToEditor({ ships, onChange }: { ships: ShipDraft[]; onChange: (s: ShipDraft[]) => void }) {
  const blank = (): ShipDraft => ({ id: crypto.randomUUID(), company: "", address: "", gstin: "" });
  const [d, setD] = useState<ShipDraft>(blank);
  const editing = ships.some((s) => s.id === d.id);
  const put = () => {
    if (!d.company.trim()) return;
    onChange(editing ? ships.map((s) => (s.id === d.id ? d : s)) : [...ships, d]);
    setD(blank());
  };
  return (
    <div className="space-y-3 rounded-2xl border border-violet-200 bg-violet-50/40 p-3">
      <div>
        <div className="text-sm font-semibold text-violet-950">Dispatch to (companies), if not the customer</div>
        <div className="text-xs text-violet-800/70">E.g. Mahindra pays, goods go to Lear. Add each company with its own address.</div>
      </div>
      {ships.length > 0 && (
        <div className="grid gap-2 md:grid-cols-2">
          {ships.map((s, i) => (
            <div key={s.id} className={`flex justify-between gap-2 rounded-xl border bg-white p-3 ${s.id === d.id ? "border-violet-400 ring-2 ring-violet-200" : "border-violet-200"}`}>
              <ShipCard s={s} n={i + 1} />
              <div className="flex shrink-0 flex-col gap-1">
                <button type="button" className="text-xs text-violet-700 hover:underline" onClick={() => setD(s)}>Edit</button>
                <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => { onChange(ships.filter((x) => x.id !== s.id)); if (s.id === d.id) setD(blank()); }}>Remove</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {/* leaving the box (e.g. pressing Save location) keeps a typed company even without "+ Add" */}
      <div className="grid gap-2 rounded-xl border border-dashed border-violet-300 bg-white p-3 sm:grid-cols-2" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && put()}>
        <label className="space-y-1 text-xs font-medium text-slate-600">
          Company name *
          <input className="input w-full" placeholder="e.g. Lear Automotive" value={d.company} onChange={(e) => setD({ ...d, company: e.target.value })} />
        </label>
        <label className="space-y-1 text-xs font-medium text-slate-600">
          GSTIN
          <input className="input w-full" value={d.gstin} onChange={(e) => setD({ ...d, gstin: e.target.value.toUpperCase() })} />
        </label>
        <label className="space-y-1 text-xs font-medium text-slate-600 sm:col-span-2">
          Dispatch address
          <textarea className="input w-full" rows={2} placeholder="Full address where the goods go" value={d.address} onChange={(e) => setD({ ...d, address: e.target.value })} />
        </label>
        <div className="flex gap-2 sm:col-span-2">
          <button type="button" className="btn border-violet-300 text-violet-800" disabled={!d.company.trim()} onClick={put}>{editing ? "Update company" : ships.length ? "+ Add another company" : "+ Add company"}</button>
          {editing && <button type="button" className="btn" onClick={() => setD(blank())}>Cancel edit</button>}
        </div>
      </div>
    </div>
  );
}

export function ShipCard({ s, n }: { s: Pick<ShipDraft, "company" | "address" | "gstin"> | ShipTo; n?: number }) {
  return (
    <div className="min-w-0 text-sm">
      <div className="font-semibold text-violet-900">{n != null && <span className="mr-1 text-violet-400">{n}.</span>}{s.company}</div>
      {s.gstin && <div className="text-xs text-slate-500">GSTIN {s.gstin}</div>}
      {s.address ? <div className="mt-0.5 whitespace-pre-line text-xs text-slate-600">{s.address}</div> : <div className="mt-0.5 text-xs text-amber-700">No address yet</div>}
    </div>
  );
}

export function LocationCard({ l, customer, ships = [] }: { l: CustLocation; customer?: string; ships?: ShipTo[] }) {
  const mine = ships.filter((s) => s.location_id === l.id);
  return (
    <div className="space-y-2 text-sm">
      <div>
        <div className="font-semibold text-slate-900">{locationName(l)}</div>
        <div className="text-xs text-slate-500">{[l.state, l.gstin && "GSTIN " + l.gstin, customer && "billed to " + customer].filter(Boolean).join(" · ")}</div>
        {l.address && <div className="mt-1 whitespace-pre-line text-xs text-slate-600">{l.address}</div>}
      </div>
      {mine.length > 0 && (
        <div className="space-y-1.5 border-t border-slate-100 pt-2">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-violet-700">Dispatch to</div>
          {mine.map((s, i) => <ShipCard key={s.id} s={s} n={i + 1} />)}
        </div>
      )}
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
                    onClick={() => run(() => storeLocation(loc.id, c.id, loc.v), () => setLoc(null))}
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
                  <LocationCard l={l} customer={c.name} ships={data.shipTos} />
                  <div className="flex shrink-0 flex-col gap-1">
                    <button className="btn px-2 py-1 text-xs" onClick={() => setLoc({ id: l.id, v: locDraftOf(l, data.shipTos) })}>Edit</button>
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
