import { test } from "node:test";
import assert from "node:assert/strict";
import { parseEbom, bomLines, fgStage } from "./ebom.ts";

const NAP = "Napino Auto & Electronics Ltd.";
const DP = (d: string, p: string) => `Development No :- ${d}\nProduction No :- ${p}`;
// rows as exceljs gives them for "MY26 Boss Mode Switch - Coventry Grey_EBOM_Rev 00.xlsx"
const grid = [
  [],
  [],
  [null, null, NAP, NAP, NAP, NAP, NAP, NAP, "Document No.: ", "PL-BMS-MY26-COV-GY"],
  ["  ", "  ", "  ", "  BILL OF MATERIAL/PART LIST", "  BILL OF MATERIAL/PART LIST", "", "", "", "Revision: ", "00"],
  ["Product:  ", "BOSS MODE SWITCH_COVENTRY GRAY ", "BOSS MODE SWITCH_COVENTRY GRAY ", "Customer Name: ", "TM-SEATING", "Napino Part No./ Rev No:   \n", DP("DEV-SK-08251", "190750112100986"), DP("DEV-SK-08251", "190750112100986"), "Date: ", "08.10.2026"],
  ["Model: ", "MY26", "MY26", "Customer Part No./ Rev. No: ", "E6TV5-81205", "Napino Part No./ Rev No:   \n", DP("DEV-SK-08251", "190750112100986"), "", "Page No.: ", "01 of 02"],
  ["S. No.", "COMPONENT DESCRIPTION", "COMPONENT DESCRIPTION", " MANUFACTURER\n PART NO.", "MAKE", "SAP CODE", "UNIT", "NORM", " LEGEND", "REMARK"],
  [1, "BOSS MODE SWITCH_COVENTRY GRAY ", "", DP("DEV-SK-08251", "190750112100986"), "Napino Auto", "RFGSAWBOSSMODCONVG", "Nos", 1, "-", "ASSY"],
  [1.1, "BOSS MODE SWITCH_COVENTRY GRAY_Sub Assembly", "", DP("DEV-SK-08496", "190750112300401"), "---", "---", "Nos", 1, "-", "Sub-ASSY"],
  ["1.1.1", "BEZEL - COVENTRY GRAY ", "", DP("DEV-SK-08254", "190750112203886"), "RADIX DIES & MOULDS PVT. LTD", "A72SW02405", "Nos", 1, "N ", "PM"],
  ["1.1.2", "PA BUTTON RECLINER", "", "190634112202705", "DIAS-C / THREESONS", "A72SW01573", "Nos", 1, "N ", "PM"],
  ["1.1.2.1", "BUTTON RECLINER", "", "190634112202706", "DIAS-C / THREESONS", "---", "Nos", 1, "N ", "PM"],
  ["1.1.5", "PUSHER", "", "190634112202710", "DIAS-C TOOLS AND COMPONENTS", "A72SW01588", "Nos", 4, "N ", "PM"],
  ["1.1.8", "PCB CP", "", "---", "SUN ELECTRONICS PVT LTD ", "A20ED01568 / SFGEDBOSSMODESWITCH", "Nos", 1, "N ", "SUB ASSY"],
  ["1.1.9", "MECHANICAL GREASE 'BERULUB FR 16", null, "85 001", "MULTIBOND CORP.", "---", "g", "0.1 gm \nTO  \n0.3 gm", "C", "BO"],
  [],
  ["Remarks : ", "Remarks : "],
  ["Prepared By : ST", "", "", "Checked By : SJ"],
];

test("R&D EBOM: header, FG code and flattened child parts", () => {
  const e = parseEbom(grid)!;
  assert.equal(e.product, "BOSS MODE SWITCH_COVENTRY GRAY");
  assert.equal(e.customer, "TM-SEATING");
  assert.equal(e.customerPartNo, "E6TV5-81205");
  assert.equal(e.model, "MY26");
  assert.equal(e.devNo, "DEV-SK-08251");
  assert.equal(e.prodNo, "190750112100986");
  assert.equal(e.doc, "PL-BMS-MY26-COV-GY");
  assert.equal(e.rev, "00");
  assert.equal(e.date, "08.10.2026");
  assert.equal(e.fgCode, "RFGSAWBOSSMODCONVG");
  assert.equal(fgStage(e.fgCode), "Development");

  const { lines, skipped } = bomLines(e);
  // sub-assembly 1.1 passes through; 1.1.2.1 is inside the PA part; PCB takes the SFG code
  assert.deepEqual(lines.map((l) => [l.code, l.qty]), [["A72SW02405", 1], ["A72SW01573", 1], ["A72SW01588", 4], ["SFGEDBOSSMODESWITCH", 1]]);
  assert.deepEqual(lines[3].alt, ["A20ED01568"]);
  assert.deepEqual(skipped.map((s) => s.sno), ["1.1.9"]);
});

test("R&D EBOM: PDF read as tab text (label and value in one cell)", () => {
  const text = [
    "Product: BOSS MODE SWITCH\tCustomer Name: TM-SEATING",
    "Customer Part No./ Rev. No: E6TV5-81205\tDevelopment No :- DEV-SK-1 Production No :- 1907",
    "S. No.\tCOMPONENT DESCRIPTION\tMANUFACTURER PART NO.\tMAKE\tSAP CODE\tUNIT\tNORM",
    "1\tBOSS MODE SWITCH\t\tNapino\tFGSAWBOSSMOD\tNos\t1",
    "1.1\tHOUSING\t\tRADIX\tA72SW01581\tNos\t2",
  ].map((l) => l.split("\t"));
  const e = parseEbom(text)!;
  assert.equal(e.customerPartNo, "E6TV5-81205");
  assert.equal(e.product, "BOSS MODE SWITCH");
  assert.equal(fgStage(e.fgCode), "Mass production");
  assert.deepEqual(bomLines(e).lines.map((l) => [l.code, l.qty]), [["A72SW01581", 2]]);
});
