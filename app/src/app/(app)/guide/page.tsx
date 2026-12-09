const steps: [string, string, string[]][] = [
  ["1", "Monthly cycle (S&OP)", [
    "Customer schedules arrive → open last month's plan → Settings → New revision (tick “roll forward” for a new month).",
    "Sales & production plan: paste the new schedule straight from Excel, update FG / WIP / line stock.",
    "Capacity & manpower: check red load cells; fix by planned shifts (overtime / extra shift) or by moving FGs to another line.",
    "MRP: update child-part stock (store, quality, NPD, R/W, line, GRN pending, open PO, GIT). Red cells = order now.",
    "Supplier schedule: release quantities to suppliers; download Excel to mail. Mark the plan Released.",
  ]],
  ["2", "Daily control", [
    "Daily production: enter OK / rejected quantity, downtime and reason per line and shift.",
    "The month-to-date table shows adherence against pro-rata plan and the run-rate needed per day to still close the month.",
    "Dashboard action list shows capacity gaps, material shortages, FGs without BOM or line, parts without rate.",
  ]],
];

const formulas: [string, string][] = [
  ["Safety stock (month m)", "round( next month's demand ÷ next month's working days × safety days ). FG: 10 days. Child parts: 15 days in month 1, 6 days after."],
  ["Total FG stock", "FG stock + WIP + line stock"],
  ["Production plan (MPS)", "max(0, cumulative sales up to m + safety stock(m) − total stock − production already planned for earlier months)"],
  ["Closing stock", "total stock + cumulative production − cumulative sales"],
  ["Stock days", "closing stock ÷ next month's daily demand"],
  ["Line load", "Σ production plan of the line's FGs. Shifts required = load ÷ (capacity per shift × working days). Capacity = capacity/shift × planned shifts × working days."],
  ["Manpower", "Σ (men per shift × planned shifts) + absenteeism cover; gap = required − available"],
  ["Gross requirement (child part)", "Σ over FGs ( production plan × BOM qty )"],
  ["Total part stock", "store + quality + NPD + R/W + line + GRN pending + balance MRP (open PO) + GIT − balance production"],
  ["MRP", "same netting as the MPS, then rounded up to packing standard; additional purchase is added in month 1"],
  ["Change vs tentative", "MRP now − MRP given to the supplier in the previous revision (filled automatically when you create a revision)"],
  ["Adherence", "actual MTD ÷ (monthly plan × days reported ÷ working days). Needed per day = balance ÷ remaining working days."],
];

export default function Guide() {
  return (
    <div className="max-w-4xl space-y-5">
      <h1 className="h1">How PPC Desk works</h1>
      {steps.map(([n, title, items]) => (
        <section key={n} className="card">
          <h2 className="mb-2 font-semibold">{title}</h2>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
            {items.map((x) => <li key={x}>{x}</li>)}
          </ol>
        </section>
      ))}
      <section className="card">
        <h2 className="mb-2 font-semibold">Formulas (same as the Excel, with its bugs fixed)</h2>
        <table className="w-full text-sm">
          <tbody>
            {formulas.map(([k, v]) => (
              <tr key={k} className="border-t border-slate-100 align-top">
                <td className="w-56 py-1.5 pr-3 font-medium">{k}</td>
                <td className="py-1.5 text-slate-700">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="card text-sm text-slate-700">
        <h2 className="mb-2 font-semibold">Grid tips</h2>
        <p>Yellow cells are editable. Copy a block in Excel and press Ctrl+V on the first cell: it fills right and down. Enter / arrow keys move between cells. Results recalculate as you type; press Save changes to keep them.</p>
      </section>
    </div>
  );
}
