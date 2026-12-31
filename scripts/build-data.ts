// Regenerate committed data: npm run data
// Options: npm run data -- --refresh
//          npm run data -- /path/to/Most-Recent-Cohorts-Institution_MMDDYYYY.zip
import { readFileSync, writeFileSync } from "node:fs";
import { fetchScorecard } from "./fetch-scorecard.ts";
import { readObjects } from "./csv.ts";
import { buildMajors } from "./majors.ts";
import type { College } from "../src/lib/college.ts";

const args = process.argv.slice(2);
for (const arg of args) {
  if (arg.startsWith("--") && arg !== "--refresh") throw new Error("Unknown option: " + arg);
}
const localFiles = args.filter((arg) => !arg.startsWith("--"));
if (localFiles.length > 1) throw new Error("Pass at most one Scorecard zip file");

const reviewedRelease = "2026-11-02";
const dictionaryUrl = "https://collegescorecard.ed.gov/files/CollegeScorecardDataDictionary.xlsx";
const file = await fetchScorecard({
  ...(localFiles[0] ? { file: localFiles[0] } : {}),
  refresh: args.includes("--refresh"),
});
if (file.releaseDate !== reviewedRelease) {
  throw new Error(
    "Scorecard release " + file.releaseDate + " has not been reviewed. Update the cohort metadata and reviewedRelease in scripts/build-data.ts using " + dictionaryUrl,
  );
}

const root = new URL("../", import.meta.url);
const schools = readObjects(readFileSync(new URL("data/schools.csv", root), "utf8"), [
  "unitid", "scorecard_name", "city", "state", "display_name",
]).map((s) => ({
  id: s.unitid ?? "",
  name: s.scorecard_name ?? "",
  city: s.city ?? "",
  state: s.state ?? "",
  displayName: s.display_name ?? "",
}));
const wanted = new Set<string>();
for (const school of schools) {
  if (!/^\d+$/.test(school.id)) throw new Error("Invalid UNITID: " + school.id);
  if (wanted.has(school.id)) throw new Error("Duplicate UNITID in data/schools.csv: " + school.id);
  wanted.add(school.id);
}

const identifiers = ["UNITID", "INSTNM", "CITY", "STABBR", "CONTROL", "CURROPER"] as const;
const valueFields = [
  "MD_EARN_WNE_4YR", "GRAD_DEBT_MDN", "TUITIONFEE_IN", "TUITIONFEE_OUT", "BOOKSUPPLY",
  "ROOMBOARD_ON", "OTHEREXPENSE_ON", "ROOMBOARD_OFF", "OTHEREXPENSE_OFF",
] as const;
type ValueField = typeof valueFields[number];

const selected = readObjects(
  readFileSync(file.csvPath, "utf8"),
  [...identifiers, ...valueFields],
  undefined,
  (values, headers) => wanted.has(values[headers.indexOf("UNITID")] ?? ""),
);
const institutions = new Map<string, Record<string, string>>();
for (const row of selected) {
  const id = row.UNITID!;
  if (institutions.has(id)) throw new Error("Duplicate UNITID in Scorecard: " + id);
  institutions.set(id, row);
}

function add(values: (number | null)[]): number | null {
  let total = 0;
  for (const value of values) {
    if (value === null) return null;
    total += value;
  }
  return total;
}

const colleges: College[] = schools.map((school) => {
  const row = institutions.get(school.id);
  const missing: College["missing"] = {};
  function value(field: ValueField): number | null {
    const raw = (row?.[field] ?? "").trim();
    if (raw === "PS") {
      missing[field] = "suppressed";
      return null;
    }
    if (raw === "" || raw === "NA" || raw === "NULL" || raw === "null") {
      missing[field] = "not-reported";
      return null;
    }
    const number = Number(raw);
    if (!Number.isFinite(number)) throw new Error("Invalid " + field + " for " + school.id + ": " + raw);
    return number;
  }

  let statusNote: string | undefined;
  if (!row) statusNote = "Not found in the current College Scorecard release.";
  else if (row.CURROPER === "0") statusNote = "This institution is listed as closed by College Scorecard.";
  else if (row.CURROPER !== "1") statusNote = "Current operating status was not reported by College Scorecard.";
  if (statusNote) console.warn(school.name + " (" + school.id + "): " + statusNote);

  const controlRaw = row?.CONTROL;
  let control: College["control"] = null;
  if (controlRaw === "1") control = 1;
  else if (controlRaw === "2") control = 2;
  else if (controlRaw === "3") control = 3;
  else missing.CONTROL = controlRaw === "PS" ? "suppressed" : "not-reported";

  const earnings4yr = value("MD_EARN_WNE_4YR");
  const medianDebt = value("GRAD_DEBT_MDN");
  const tuitionInState = value("TUITIONFEE_IN");
  const tuitionOutOfState = value("TUITIONFEE_OUT");
  const books = value("BOOKSUPPLY");
  let roomBoard = value("ROOMBOARD_ON");
  let otherExpenses = value("OTHEREXPENSE_ON");
  let livingArrangement: College["livingArrangement"] = "on-campus";

  if (roomBoard === null && otherExpenses === null) {
    const offRoom = value("ROOMBOARD_OFF");
    const offOther = value("OTHEREXPENSE_OFF");
    roomBoard = offRoom;
    otherExpenses = offOther;
    livingArrangement = offRoom === null && offOther === null ? null : "off-campus";
  }

  const isPrivate = control === 2 || control === 3;
  const singlePrice = isPrivate && tuitionInState !== null && tuitionOutOfState !== null &&
    tuitionInState === tuitionOutOfState;
  if (isPrivate && tuitionInState !== null && tuitionOutOfState !== null && !singlePrice) {
    console.warn("Private school with different tuition values: " + school.name + " (" + school.id + ")");
  }

  const costInState = add([tuitionInState, books, roomBoard, otherExpenses]);
  const costOutOfState = singlePrice ? costInState : add([tuitionOutOfState, books, roomBoard, otherExpenses]);
  function payback(cost: number | null): number | null {
    if (cost === null || earnings4yr === null || earnings4yr <= 0) return null;
    return 4 * cost / earnings4yr;
  }

  const affected: string[] = Object.keys(missing);
  if (earnings4yr !== null && earnings4yr <= 0) affected.push("MD_EARN_WNE_4YR (not positive)");
  if (affected.length) {
    console.warn(school.name + " (" + school.id + "): " +
      affected.map((field) => field + (missing[field] ? " [" + missing[field] + "]" : "")).join(", "));
  }

  return {
    id: Number(school.id),
    name: row?.INSTNM || school.name,
    displayName: school.displayName,
    city: row?.CITY || school.city,
    state: row?.STABBR || school.state,
    control,
    singlePrice,
    rank: null,
    inStateRank: null,
    outOfStateRank: null,
    earnings4yr,
    medianDebt,
    tuitionInState,
    tuitionOutOfState,
    books,
    roomBoard,
    otherExpenses,
    livingArrangement,
    costInState,
    costOutOfState,
    paybackInState: payback(costInState),
    paybackOutOfState: payback(costOutOfState),
    missing,
    ...(statusNote ? { statusNote } : {}),
  };
});

const collator = new Intl.Collator("en-US", { sensitivity: "base" });
function byName(a: College, b: College): number {
  return collator.compare(a.displayName, b.displayName) || a.id - b.id;
}
function assignRanks(metric: "paybackInState" | "paybackOutOfState", rankKey: "rank" | "inStateRank" | "outOfStateRank") {
  const ranked = colleges.filter((c) => c[metric] !== null).sort((a, b) =>
    a[metric]! - b[metric]! ||
    (b.earnings4yr ?? 0) - (a.earnings4yr ?? 0) ||
    byName(a, b),
  );
  ranked.forEach((college, index) => { college[rankKey] = index + 1; });
}
assignRanks("paybackOutOfState", "rank");
assignRanks("paybackInState", "inStateRank");
assignRanks("paybackOutOfState", "outOfStateRank");
colleges.sort((a, b) => {
  if (a.rank !== null && b.rank !== null) return a.rank - b.rank;
  if (a.rank !== null) return -1;
  if (b.rank !== null) return 1;
  return byName(a, b);
});

const costDefinitions = {
  TUITIONFEE_IN: "In-state tuition and fees",
  TUITIONFEE_OUT: "Out-of-state tuition and fees",
  BOOKSUPPLY: "Estimated books and supplies",
  ROOMBOARD_ON: "On-campus room and board",
  OTHEREXPENSE_ON: "On-campus other expenses",
  ROOMBOARD_OFF: "Off-campus room and board (fallback)",
  OTHEREXPENSE_OFF: "Off-campus other expenses (fallback)",
};
const identifierDescriptions = {
  UNITID: "Institution ID",
  INSTNM: "Institution name",
  CITY: "City",
  STABBR: "State",
  CONTROL: "Institution control: 1 public, 2 private nonprofit, 3 private for-profit",
};
const programDebt = {
  field: "DEBT_ALL_STGP_EVAL_MDN",
  weightField: "DEBT_ALL_STGP_EVAL_N",
  description: "Median Stafford and Grad PLUS loan debt disbursed at this institution, bachelor's completers",
  cohort: "AY2022-23 and AY2023-24 completers",
  measured: "At completion",
  dollarBasis: "Not specified by College Scorecard",
  federalLoansOnly: true,
  note: "Federal Direct Subsidized and Unsubsidized Loans and Grad PLUS loans at this institution. Excludes Parent PLUS, Perkins and private loans, and interest. Only graduates who borrowed federal loans.",
};

const meta = {
  source: "U.S. Department of Education College Scorecard",
  sourceUrl: "https://collegescorecard.ed.gov/data/",
  fileName: file.fileName,
  downloadUrl: file.url,
  releaseDate: file.releaseDate,
  dictionaryUrl,
  programDebt,
  fields: {
    MD_EARN_WNE_4YR: {
      description: "Median earnings of graduates working and not enrolled 4 years after completion",
      cohort: "AY2017-18 and AY2018-19 completers",
      measured: "CY2022 and CY2023",
      dollarBasis: "2024 dollars",
    },
    GRAD_DEBT_MDN: {
      description: "The median debt for students who have completed",
      cohort: "FY2024 and FY2025 completers",
      measured: "At separation from the college",
      dollarBasis: "Not specified by College Scorecard",
      federalLoansOnly: true,
      note: "Median cumulative undergraduate federal loans accumulated at this college, among completers who borrowed federal loans. Excludes Parent PLUS, Perkins and private loans. Completers without federal loans are not included.",
    },
    ...Object.fromEntries(Object.entries(costDefinitions).map(([field, description]) => [
      field, { description, cohort: "AY2025-26", dollarBasis: "2025-26 dollars" },
    ])),
    ...Object.fromEntries(Object.entries(identifierDescriptions).map(([field, description]) => [
      field, { description, cohort: "AY2025-26", dollarBasis: null },
    ])),
    CURROPER: { description: "Currently operating institution", cohort: "PEPS as of 2026-08-27", dollarBasis: null },
  },
};
writeFileSync(new URL("data/colleges.json", root), JSON.stringify(colleges, null, 2) + "\n");
writeFileSync(new URL("data/meta.json", root), JSON.stringify(meta, null, 2) + "\n");

const money = (n: number | null) => n === null ? "—" : "$" + n.toLocaleString("en-US");
const years = (n: number | null) => n === null ? "—" : n.toFixed(2);
function line(c: College) {
  return [
    c.rank ?? "—", c.displayName,
    "earnings " + money(c.earnings4yr),
    "in-state " + money(c.costInState) + " / " + years(c.paybackInState) + " yr",
    "out-of-state " + money(c.costOutOfState) + " / " + years(c.paybackOutOfState) + " yr",
  ].join(" | ");
}
console.log("Rows: " + colleges.length);
console.log("Nulls per field:");
for (const key of Object.keys(colleges[0] ?? {}) as (keyof College)[]) {
  if (key === "statusNote") continue;
  console.log("  " + key + ": " + colleges.filter((c) => c[key] === null).length);
}
console.log("Top 10 by out-of-state payback:");
colleges.filter((c) => c.rank !== null).slice(0, 10).forEach((c) => console.log(line(c)));
console.log("Bottom 5 by out-of-state payback:");
colleges.filter((c) => c.rank !== null).slice(-5).forEach((c) => console.log(line(c)));
const unranked = colleges.filter((c) => c.rank === null);
console.log("Unranked (out-of-state): " + unranked.length);
unranked.forEach((c) => console.log(line(c)));

await buildMajors({
  ids: colleges.map((c) => c.id),
  refresh: args.includes("--refresh"),
  outPath: new URL("public/data/majors.json", root).pathname,
});
