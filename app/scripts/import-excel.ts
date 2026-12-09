// One-time load of the planner's Excel files into Supabase.
//   npm run import-excel -- "<sales workbook.xlsx>" "<MY-22.xlsx>"          (writes)
//   npm run import-excel -- --dry-run "<file>" ...                           (only parses)
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { parseWorkbooks, saveImport } from "../src/lib/excel-import.ts";

const args = process.argv.slice(2);
const dry = args.includes("--dry-run");
const files = args.filter((a) => a !== "--dry-run");
if (!files.length) throw new Error("Give the Excel file paths");
const p = await parseWorkbooks(files.map((f) => new Uint8Array(readFileSync(f)).buffer));
console.log(`start ${p.startMonth}, WD ${p.workingDays}, lines ${p.lines.length}, FGs ${p.products.length}, parts ${p.parts.length}, BOM ${p.bom.length}, MP ${p.availableManpower} (+${p.absenteeismMen} absent)`);
p.warnings.forEach((w) => console.log("  warn:", w));
if (dry) {
  console.log(JSON.stringify({ lines: p.lines, product0: p.products[0], noLine: p.products.filter((x) => !x.line).map((x) => x.code), part0: p.parts.find((x) => x.stock.store) }, null, 1));
} else {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const r = await saveImport(sb, p);
  console.log("imported:", r.report.join(", "), "plan id", r.planId);
}
