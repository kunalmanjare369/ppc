import ExcelJS from "exceljs";
import { loadPlan } from "@/lib/data";
import { computePlan, PART_STOCK_FIELDS } from "@/lib/engine";

export async function GET(_req: Request, ctx: RouteContext<"/api/plans/[id]/export">) {
  const data = await loadPlan((await ctx.params).id);
  if (!data) return new Response("Not found", { status: 404 });
  const r = computePlan(data);
  const M = r.months;
  const wb = new ExcelJS.Workbook();
  const lineName = new Map(data.lines.map((l) => [l.id, l.name]));
  const sheet = (name: string, header: string[], rows: (string | number | null)[][], frozenCols = 2) => {
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", xSplit: frozenCols, ySplit: 1 }] });
    ws.addRow(header).font = { bold: true };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
    rows.forEach((x) => ws.addRow(x));
    ws.columns.forEach((c, i) => (c.width = i < frozenCols + 1 ? 22 : 11));
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: header.length } };
  };
  const m = (p: string) => M.map((x) => `${p} ${x}`);
  const days = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);

  sheet(
    "Production plan",
    ["Customer", "FG code", "Description", "Line", ...m("Sales"), "Safety days", "Total stock", ...m("Prod"), ...m("Closing"), ...m("Stock days")],
    r.fg
      .filter((f) => f.input.sales.some((s) => s) || f.totalStock)
      .map((f) => [f.product.customer, f.product.code, f.product.name, lineName.get(f.product.line_id ?? "") ?? "", ...f.input.sales.slice(0, M.length), f.input.safety_days, f.totalStock, ...f.net.orders, ...f.net.closing, ...f.net.stockDays.map(days)]),
    3,
  );
  sheet(
    "Line capacity",
    ["Line", "Cap/shift", ...m("Plan"), ...m("Shifts"), ...m("Capacity"), ...m("Cap-Plan"), ...m("Load %")],
    r.lines.map((l) => [l.line.name, l.line.per_shift_capacity, ...l.planQty, ...l.shifts, ...l.capacity, ...l.diff, ...l.utilisation.map((u) => (u == null ? null : Math.round(u * 100)))]),
    1,
  );
  sheet(
    "Manpower",
    ["Line", "Men/shift", ...M],
    [...r.lines.map((l) => [l.line.name, l.line.man_per_shift, ...l.men]), ["Absenteeism", null, ...M.map(() => data.plan.absenteeism_men)], ["TOTAL", null, ...r.manpower], ["Available", null, ...M.map(() => data.plan.available_manpower)]],
    1,
  );
  sheet(
    "MRP",
    ["Part code", "Description", "Supplier", ...m("Gross"), ...PART_STOCK_FIELDS.map(([, l]) => l), "Total stock", "Pack std", ...m("MRP"), ...m("Tentative"), ...m("Change"), ...m("Closing"), ...m("Stock days"), "Rate", ...m("Value")],
    r.parts
      .filter((p) => p.gross.some((g) => g) || p.stock)
      .map((p) => [
        p.part.code, p.part.name, p.part.supplier, ...p.gross, ...PART_STOCK_FIELDS.map(([k]) => p.input[k]), p.stock, p.part.pack_std,
        ...p.net.orders, ...M.map((_, i) => p.input.tentative[i] ?? 0), ...p.tentDiff, ...p.net.closing, ...p.net.stockDays.map(days), p.part.unit_rate, ...p.value.map(Math.round),
      ]),
    2,
  );
  sheet(
    "Supplier schedule",
    ["Supplier", "Part code", "Description", "Rate", ...m("Qty"), ...m("Value")],
    r.parts
      .filter((p) => p.net.orders.some((o) => o))
      .sort((a, b) => (a.part.supplier ?? "~").localeCompare(b.part.supplier ?? "~"))
      .map((p) => [p.part.supplier ?? "(no supplier)", p.part.code, p.part.name, p.part.unit_rate, ...p.net.orders, ...p.net.orders.map((o) => Math.round(o * p.part.unit_rate))]),
    3,
  );
  const buf = await wb.xlsx.writeBuffer();
  const file = `${data.plan.name.replace(/[^\w.-]+/g, "_")}.xlsx`;
  return new Response(buf, {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${file}"` },
  });
}
