"use client";

export type NumProps = { name: string; value: number | null; max: number; zero?: boolean; nullable?: boolean; onSet: (v: number | null) => void };
/** Saved on Enter or when leaving the box; a wrong value goes back to the old one. */
export function Num({ name, value, max, zero, nullable, onSet }: NumProps) {
  return (
    <input
      key={String(value)}
      aria-label={name}
      inputMode="decimal"
      defaultValue={value ?? ""}
      placeholder={nullable ? "—" : "0"}
      className="w-20 rounded-lg bg-amber-50 px-2 py-1 text-right text-sm font-semibold tabular-nums text-slate-900 outline-none ring-1 ring-amber-200 focus:ring-2 focus:ring-brand-500"
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      onBlur={(e) => {
        const s = e.target.value.replace(/,/g, "").trim();
        const v = s === "" ? null : Number(s);
        const ok = v === null ? nullable : Number.isFinite(v) && v <= max && (zero ? v >= 0 : v > 0);
        if (!ok) e.target.value = value == null ? "" : String(value);
        else if (v !== value) {
          if (v === null) e.target.value = String(value); // a box with a calculated value shows it again when emptied
          onSet(v);
        }
      }}
    />
  );
}
