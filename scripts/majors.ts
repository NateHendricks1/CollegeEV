import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { basename, join, resolve } from "node:path";
import { cacheDir } from "./fetch-scorecard.ts";
import { readObjects } from "./csv.ts";

// The field-of-study file is published separately from the institution file.
// Its name carries the October 15, 2026 date; it is the most recent field-of-study release listed on the data page.
export const fieldOfStudyRelease = "2026-10-15";
const dataPage = "https://collegescorecard.ed.gov/data/";

export type MajorKind = "major" | "area";
export interface MajorDef {
  id: string;
  name: string;
  kind: MajorKind;
  area: string;
  cips: string[];
}

// Specific 4-digit CIP majors with EARN_MDN_4YR for at least 40 of the 100 colleges.
const specific: [string, string, string][] = [
  ["4506", "Economics", "social-sciences"],
  ["4510", "Political Science", "social-sciences"],
  ["2601", "Biology", "biology"],
  ["1419", "Mechanical Engineering", "engineering"],
  ["2301", "English", "english"],
  ["5401", "History", "history"],
  ["2701", "Mathematics", "mathematics"],
  ["4201", "Psychology", "psychology"],
  ["4511", "Sociology", "social-sciences"],
  ["5202", "Business Administration", "business"],
  ["1107", "Computer Science", "computer-information"],
  ["1407", "Chemical Engineering", "engineering"],
  ["1410", "Electrical Engineering", "engineering"],
  ["1405", "Biomedical Engineering", "engineering"],
  ["1408", "Civil Engineering", "engineering"],
  ["0301", "Natural Resources & Conservation", "natural-resources"],
  ["5007", "Fine & Studio Arts", "arts"],
  ["1409", "Computer Engineering", "engineering"],
  ["1609", "Romance Languages", "languages"],
  ["5203", "Accounting", "business"],
  ["0901", "Communication & Media Studies", "communication"],
  ["4005", "Chemistry", "physical-sciences"],
  ["5208", "Finance", "business"],
  ["4502", "Anthropology", "social-sciences"],
  ["1101", "Computer & Information Sciences", "computer-information"],
  ["5138", "Nursing", "health"],
  ["5214", "Marketing", "business"],
  ["5005", "Drama & Theatre Arts", "arts"],
];

// Broad areas: 2-digit CIP families, or groups of families, with a plain name.
const areas: [string, string, string[]][] = [
  ["computer-information", "Computer & Information Sciences", ["11"]],
  ["engineering", "Engineering", ["14"]],
  ["business", "Business", ["52"]],
  ["social-sciences", "Social Sciences", ["45"]],
  ["psychology", "Psychology", ["42"]],
  ["biology", "Biological Sciences", ["26"]],
  ["health", "Health Professions", ["51"]],
  ["mathematics", "Mathematics & Statistics", ["27"]],
  ["physical-sciences", "Physical Sciences", ["40"]],
  ["english", "English Language & Literature", ["23"]],
  ["history", "History", ["54"]],
  ["arts", "Visual & Performing Arts", ["50"]],
  ["communication", "Communication & Journalism", ["09"]],
  ["languages", "Foreign Languages & Linguistics", ["16"]],
  ["interdisciplinary", "Interdisciplinary Studies", ["30"]],
  ["natural-resources", "Natural Resources & Conservation", ["03"]],
  ["education", "Education", ["13"]],
  ["social-services", "Public Affairs & Social Services", ["44"]],
  ["area-studies", "Area, Ethnic & Gender Studies", ["05"]],
  ["architecture", "Architecture", ["04"]],
  ["liberal-arts", "Liberal Arts & Humanities", ["24"]],
  ["philosophy", "Philosophy & Religious Studies", ["38", "39"]],
  ["agriculture", "Agriculture", ["01"]],
  ["parks-recreation", "Parks, Recreation & Fitness", ["31"]],
  ["family-consumer", "Family & Consumer Sciences", ["19"]],
  ["security", "Homeland Security & Criminal Justice", ["43"]],
];

const areaSlugs = new Set(areas.map(([id]) => id));

// Broad areas: area-<slug> (area-psychology). Specific majors: the slug of their name (computer-science).
// A specific major whose slug was previously shared with a broad area gets major-<slug> (major-psychology),
// leaving the old ambiguous URL free to resolve to the broad area (see src/lib/major-ids.ts).
export const majorDefs: MajorDef[] = [
  ...areas.map(([id, name, cips]) => ({ id: "area-" + id, name, kind: "area" as const, area: "area-" + id, cips })),
  ...specific.map(([cip, name, area]) => {
    const id = slug(name);
    return { id: areaSlugs.has(id) ? "major-" + id : id, name, kind: "major" as const, area: "area-" + area, cips: [cip] };
  }),
];

{
  const seen = new Set<string>();
  for (const def of majorDefs) {
    if (seen.has(def.id) || areaSlugs.has(def.id)) throw new Error("Duplicate or legacy major id: " + def.id);
    seen.add(def.id);
    if (!seen.has(def.area)) throw new Error("Unknown area for major: " + def.id);
  }
}

function slug(name: string): string {
  return name.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

async function fetchFieldOfStudy(options: { refresh?: boolean } = {}) {
  const html = await (await fetch(dataPage)).text();
  const links = [...html.matchAll(/https?:\/\/[^"'<>\s]+\/Most-Recent-Cohorts-Field-of-Study_\d{8}\.zip/g)].map(m => m[0]);
  const dated = links.map(url => {
    const fileName = basename(new URL(url).pathname);
    const m = fileName.match(/_(\d{2})(\d{2})(\d{4})\.zip$/)!;
    return { url, fileName, releaseDate: m[3] + "-" + m[1] + "-" + m[2] };
  }).sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));
  const file = dated[0];
  if (!file) throw new Error("No field-of-study download found on " + dataPage);
  if (file.releaseDate !== fieldOfStudyRelease) {
    throw new Error("Field-of-study release " + file.releaseDate + " has not been reviewed. Update fieldOfStudyRelease and the cohort metadata in scripts/majors.ts.");
  }
  mkdirSync(cacheDir, { recursive: true });
  const zipPath = join(cacheDir, file.fileName);
  const csvName = "Most-Recent-Cohorts-Field-of-Study.csv";
  const dir = join(cacheDir, file.fileName.replace(/\.zip$/, ""));
  const csvPath = join(dir, csvName);
  if (options.refresh || !existsSync(zipPath)) {
    console.log("Downloading " + file.url);
    const response = await fetch(file.url);
    if (!response.ok) throw new Error("Download failed (" + response.status + "): " + file.url);
    const temp = zipPath + ".download";
    writeFileSync(temp, new Uint8Array(await response.arrayBuffer()));
    execFileSync("unzip", ["-tq", temp], { stdio: "pipe" });
    renameSync(temp, zipPath);
    rmSync(csvPath, { force: true });
  }
  if (!existsSync(csvPath)) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(csvPath, execFileSync("unzip", ["-p", zipPath, csvName], { maxBuffer: 1024 * 1024 * 1024 }));
  }
  return { ...file, csvPath };
}

type Reason = "suppressed" | "not-reported";
interface Program {
  earnings: number | null;
  count: number | null;
  reason?: Reason;
  debt: number | null;
  debtCount: number | null;
  debtReason?: Reason;
}

export async function buildMajors(options: {
  ids: number[];
  refresh?: boolean;
  outPath: string;
}) {
  const file = await fetchFieldOfStudy({ refresh: options.refresh });
  const wanted = new Set(options.ids.map(String));
  const rows = readObjects(
    readFileSync(file.csvPath, "utf8"),
    ["UNITID", "CIPCODE", "CIPDESC", "CREDLEV", "EARN_MDN_4YR", "EARN_COUNT_WNE_4YR", "DEBT_ALL_STGP_EVAL_MDN", "DEBT_ALL_STGP_EVAL_N"],
    r => r.CREDLEV === "3" && wanted.has(r.UNITID!),
  );

  // programs[unitid][cip4]
  const programs = new Map<number, Map<string, Program>>();
  for (const r of rows) {
    const id = Number(r.UNITID);
    const cip = r.CIPCODE!.padStart(4, "0");
    const raw = r.EARN_MDN_4YR!.trim();
    const debtRaw = r.DEBT_ALL_STGP_EVAL_MDN!.trim();
    const debt = /^\d+(\.\d+)?$/.test(debtRaw) ? Number(debtRaw) : null;
    const debtData = {
      debt,
      debtCount: debt !== null && /^\d+$/.test(r.DEBT_ALL_STGP_EVAL_N!.trim()) ? Number(r.DEBT_ALL_STGP_EVAL_N) : null,
      ...(debt === null ? { debtReason: (debtRaw === "PS" ? "suppressed" : "not-reported") as Reason } : {}),
    };
    let program: Program;
    if (/^\d+(\.\d+)?$/.test(raw)) {
      const count = /^\d+$/.test(r.EARN_COUNT_WNE_4YR!.trim()) ? Number(r.EARN_COUNT_WNE_4YR) : null;
      program = { earnings: Number(raw), count, ...debtData };
    } else {
      program = { earnings: null, count: null, reason: raw === "PS" ? "suppressed" : "not-reported", ...debtData };
    }
    if (!programs.has(id)) programs.set(id, new Map());
    const byCip = programs.get(id)!;
    if (byCip.has(cip)) throw new Error("Duplicate field-of-study row: " + id + " " + cip);
    byCip.set(cip, program);
  }

  const ids = [...options.ids].sort((a, b) => a - b);
  const majors = majorDefs.map(def => {
    const earnings: (number | null)[] = [];
    const missing: (Reason | null)[] = [];
    const debt: (number | null)[] = [];
    const debtMissing: (Reason | null)[] = [];
    for (const id of ids) {
      const byCip = programs.get(id);
      const matches = byCip
        ? [...byCip.entries()].filter(([cip]) => def.kind === "major" ? def.cips.includes(cip) : def.cips.includes(cip.slice(0, 2)))
        : [];
      const usable = matches.filter(([, p]) => p.earnings !== null);
      // Debt uses the same rules, weighted by each program's federal loan borrowers.
      const debtUsable = matches.map(([, p]) => p).filter(p => p.debt !== null);
      if (debtUsable.length === 0) {
        debt.push(null);
        debtMissing.push(matches.some(([, p]) => p.debtReason === "suppressed") ? "suppressed" : "not-reported");
      } else {
        if (def.kind === "major") {
          debt.push(debtUsable[0]!.debt);
        } else {
          let weighted = 0, weight = 0;
          for (const p of debtUsable) {
            const w = p.debtCount && p.debtCount > 0 ? p.debtCount : 0;
            weighted += p.debt! * w;
            weight += w;
          }
          debt.push(weight > 0 ? Math.round(weighted / weight) : Math.round(debtUsable.reduce((s, p) => s + p.debt!, 0) / debtUsable.length));
        }
        debtMissing.push(null);
      }
      if (usable.length === 0) {
        earnings.push(null);
        missing.push(matches.some(([, p]) => p.reason === "suppressed") ? "suppressed" : "not-reported");
        continue;
      }
      if (def.kind === "major") {
        earnings.push(usable[0]![1].earnings);
      } else {
        // Completer-weighted mean of program medians, weighted by graduates working and not enrolled (EARN_COUNT_WNE_4YR).
        let weighted = 0, weight = 0;
        for (const [, p] of usable) {
          const w = p.count && p.count > 0 ? p.count : 0;
          weighted += p.earnings! * w;
          weight += w;
        }
        earnings.push(weight > 0 ? Math.round(weighted / weight) : Math.round(usable.reduce((s, [, p]) => s + p.earnings!, 0) / usable.length));
      }
      missing.push(null);
    }
    return { id: def.id, name: def.name, kind: def.kind, area: def.area, cips: def.cips, earnings, missing, debt, debtMissing };
  });

  const output = {
    source: "U.S. Department of Education College Scorecard, Most Recent Cohorts (Field of Study)",
    fileName: file.fileName,
    downloadUrl: file.url,
    releaseDate: file.releaseDate,
    field: "EARN_MDN_4YR",
    weightField: "EARN_COUNT_WNE_4YR",
    debtField: "DEBT_ALL_STGP_EVAL_MDN",
    debtWeightField: "DEBT_ALL_STGP_EVAL_N",
    credentialLevel: 3,
    ids,
    majors,
  };
  mkdirSync(resolve(options.outPath, ".."), { recursive: true });
  writeFileSync(options.outPath, JSON.stringify(output) + "\n");

  console.log("\nField-of-study file: " + file.fileName);
  console.log("Major coverage (colleges with a non-suppressed EARN_MDN_4YR, bachelor's):");
  const coverage = majors.map(m => ({
    name: m.name,
    kind: m.kind,
    withData: m.earnings.filter(v => v !== null).length,
    suppressed: m.missing.filter(v => v === "suppressed").length,
    notReported: m.missing.filter(v => v === "not-reported").length,
  }));
  for (const kind of ["major", "area"] as const) {
    console.log(kind === "major" ? "-- Specific majors" : "-- Broad areas");
    coverage.filter(c => c.kind === kind).sort((a, b) => b.withData - a.withData)
      .forEach(c => console.log(String(c.withData).padStart(3) + "  suppressed " + String(c.suppressed).padStart(2) + "  not offered " + String(c.notReported).padStart(2) + "  " + c.name));
  }
  console.log("\nMajor debt coverage (colleges with a non-suppressed DEBT_ALL_STGP_EVAL_MDN, bachelor's):");
  for (const m of majors) {
    console.log(String(m.debt.filter(v => v !== null).length).padStart(3) + "  suppressed " +
      String(m.debtMissing.filter(v => v === "suppressed").length).padStart(2) + "  not reported " +
      String(m.debtMissing.filter(v => v === "not-reported").length).padStart(2) + "  " + m.kind + "  " + m.name);
  }
  return output;
}
