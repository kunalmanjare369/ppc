# PPC workbook analysis (Dec-26 Rev00 + MY-22)

What the planner's two Excel files do, the logic behind them, what is wrong in them, and how PPC Desk replaces them.

## 1. What the workbooks do (the planner's monthly cycle)

| Step | Sheet | What it calculates |
|---|---|---|
| 1. Sales plan | `Prod. Quantity Calculation` (and `Sales Plan & Prod. Qty.` in MY-22) | 77 FGs × 6 months customer schedule (ISUZU, SVL, TM, ADIENT, VECV, M&M, Lear, HVAC …), working days per month |
| 2. Safety stock | same, cols L–W | `ROUND(next month sales ÷ next month WD × 10 days)` |
| 3. Requirement | cols Y–AD | `sales + SS(this month) − SS(last month)` |
| 4. FG stock | cols AF–AI | FG + WIP + Line stock |
| 5. Production plan (MPS) | cols AK–AP | cumulative requirement − stock − production already planned |
| 6. Closing stock, stock days, excess | cols AR–BK | closing = stock + prod − sales; days = closing ÷ next month daily sales |
| 7. Line load & shifts | `Shift Calculation` | Σ FG production per assembly line (11 lines); shifts typed by hand; capacity = per-shift capacity × shifts × WD; difference |
| 8. Manpower | `Manpower Calculation` | men/shift × shifts per line + 3 absenteeism; vs 49 available; monthly recruitment |
| 9. Cycle-time study | `Sheet1` | cycle time → per-shift output (≈ 22,680 s productive per shift = 378 min), ME vs actual |
| 10. BOM explosion | `Month wise final Prod.Qty.` → `BOM Comparison` (73 FGs, 514 BOM lines) → `Cum. Child Part Working.` | child part qty = Σ production plan × BOM qty (SUMIF per part) |
| 11. MRP | `MRP` (216 parts, 22 suppliers) | safety stock 15 days (month 1) then 6 days; stock = store + quality + NPD + R/W + line + GRN pending + balance MRP − balance production; MRP rounded to packing std + additional purchase; tentative vs firm difference; closing stock days and value |
| 12. Import MRP | `MRP-Import` | same, with GIT, pending POs, 7-month horizon for long-lead import parts |

## 2. Formula bugs found (all fixed in PPC Desk)

Checked against the file's own values: **December and January match exactly; from February the Excel is wrong.**

| # | Where | Bug | Effect |
|---|---|---|---|
| 1 | `Prod. Quantity Calculation` AM6 and down (Feb plan) | The IF test uses Total Stock (`AI`) but the value subtracts **Line Stock (`AH`)** | All FG stock is counted again as a requirement in February. **February is over-planned by 50,116 pcs (260,997 instead of 210,881, +24%)**. Example: AC blower switch 4-speed 11,192 instead of 3,992. |
| 2 | Same sheet AN–AP (Mar–May) | Subtract `AH` (line stock) instead of `AI` (total stock) | Netting is wrong for every FG that has FG stock (e.g. Mar +10,440 pcs). |
| 3 | Same sheet `U` (safety stock month 5) | `I6/I$3` (month 5 sales) instead of `J6/J$3` (month 6) | Wrong safety stock for April. |
| 4 | Same sheet `AC` (requirement month 5) | Uses `J6` (May sales) instead of `I6` (April sales) | April requirement uses May's demand. |
| 5 | `MRP` col AF (month 6 requirement) | `J7+W7-U7`: W and U are the *safety days* columns (6 − 6), not safety stock | Month-6 safety stock is ignored. `MRP-Import` AJ has the same mistake (gives −1). |
| 6 | `MRP` col X | Month-6 safety uses month-6 demand (no month 7): acceptable, kept as a convention | — |
| 7 | `Shift Calculation` VECV row | Adds **sales** (`E22:E25`) instead of production plan (`AK22:AK25`) like every other line | VECV line load ignores VECV FG stock. |
| 7b | `Shift Calculation` SVL row | The SVL sum also adds the 4 VECV FGs (rows 22–25) and the 2 HVAC FGs (rows 42–43), which are counted again on the VECV and HVAC lines | That load is counted twice; SVL looks busier than it is. PPC Desk puts each FG on one line (its customer's line). |
| 8 | `Shift Calculation` | 22 FGs are **not counted in any line**, several with real demand (e.g. KNOB, SWITCH INDICATOR PLATE, the 3 wiring-harness PROTO FGs, Front Cushion / Front Back wiring harness at 6,000–13,500 pcs/month) | Their load (tens of thousands of pcs) is invisible in shifts and manpower. PPC Desk flags them. |
| 9 | `Max & Min Stock` sheet | All `#REF!` | Sheet is broken. Replaced by stock days with red/amber flags. |
| 10 | `Prod. Quantity Calculation` | 9 FGs have no part code ("Lumber LH", "Front Cushion Wiring Harness", …) | Cannot be linked to a BOM. Imported as `NOCODE-…`; rename in Products. |
| 11 | BOM | 3 FGs planned with no BOM (wiring harness PROTO `RFGWHTME6TV714091`, `RFGWHTME6TV560100`, `RFGWHTME6TV551175`) | No material planned for them. Flagged on the dashboard. |
| 12 | Dates | Month headers use `+31` days (1-Dec, 1-Jan, 1-Feb, **4-Mar, 4-Apr, 5-May**) | Cosmetic, but drifts. PPC Desk uses real months. |

## 3. What PPC Desk adds beyond the Excel

- One database instead of copied sheets: masters (FG, lines, child parts, BOM) are maintained once; each month is a **plan revision**.
- **New revision** copies the last plan and stores its MRP as "tentative", so the supplier-schedule change is automatic.
- **Shifts auto-calculated** (required shifts rounded up to 0.1) with manual override, plus load %, red/amber flags.
- **Action list**: lines over capacity, material shortages, manpower gap, FGs without line/BOM, parts without rate.
- **Supplier schedule** by supplier with values, Excel download of every sheet.
- **Daily production** (plan vs actual, adherence, run-rate needed per day, rejection %, downtime): the "control" half of PPC that the Excel did not have.
- Paste from Excel into any grid; everything recalculates while you type.

## 4. Formulas used in PPC Desk

See `app/src/lib/engine.ts` (one `netting()` function serves both MPS and MRP) and the in-app "How it works" page. `npm test` checks it against the workbook's numbers.
