// Manual check:
// node scripts/check-source-list.mjs <Most-Recent-Cohorts-Institution .csv or .zip>
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const input = process.argv[2];
if (!input) {
  console.error("Usage: node scripts/check-source-list.mjs <Most-Recent-Cohorts-Institution .csv or .zip>");
  process.exit(1);
}

function forEachCSV(inputText, callback) {
  const text = inputText.replace(/^\uFEFF/, "");
  let row = [];
  let i = 0;
  while (i < text.length) {
    let field = "";
    if (text.charCodeAt(i) === 34) {
      i++;
      for (;;) {
        const quote = text.indexOf('"', i);
        if (quote === -1) throw new Error("Unterminated quoted CSV field");
        field += text.slice(i, quote);
        if (text.charCodeAt(quote + 1) === 34) {
          field += '"';
          i = quote + 2;
        } else {
          i = quote + 1;
          break;
        }
      }
    } else {
      const start = i;
      while (i < text.length) {
        const c = text.charCodeAt(i);
        if (c === 44 || c === 10 || c === 13) break;
        i++;
      }
      field = text.slice(start, i);
    }
    row.push(field);
    if (text.charCodeAt(i) === 44) {
      i++;
      if (i === text.length) row.push("");
    } else if (text.charCodeAt(i) === 10 || text.charCodeAt(i) === 13) {
      if (text.charCodeAt(i) === 13 && text.charCodeAt(i + 1) === 10) i++;
      i++;
      callback(row);
      row = [];
    } else if (i < text.length) {
      throw new Error("Unexpected character in CSV at offset " + i);
    }
  }
  if (row.length) callback(row);
}

const schools = [];
let schoolHeader;
forEachCSV(readFileSync(new URL("../data/schools.csv", import.meta.url), "utf8"), (row) => {
  if (!schoolHeader) schoolHeader = row;
  else schools.push(Object.fromEntries(schoolHeader.map((h, i) => [h, row[i] ?? ""])));
});

const wanted = new Set(schools.map((s) => s.unitid));
const data = input.endsWith(".zip")
  ? execFileSync("unzip", ["-p", input, "Most-Recent-Cohorts-Institution.csv"], {
      encoding: "utf8",
      maxBuffer: 512 * 1024 * 1024,
    })
  : readFileSync(input, "utf8");

let header;
const institutions = new Map();
forEachCSV(data, (row) => {
  if (!header) {
    header = Object.fromEntries(
      ["UNITID", "INSTNM", "CITY", "STABBR"].map((name) => {
        const index = row.indexOf(name);
        if (index < 0) throw new Error("Scorecard file is missing " + name);
        return [name, index];
      }),
    );
    return;
  }
  const id = row[header.UNITID];
  if (wanted.has(id)) {
    if (institutions.has(id)) throw new Error("Duplicate Scorecard UNITID: " + id);
    institutions.set(id, {
      name: row[header.INSTNM],
      city: row[header.CITY],
      state: row[header.STABBR],
    });
  }
});

// Reviewed naming differences between the captured list and Scorecard.
const aliases = {
  "University of Illinois at Urbana-Champaign": "University of Illinois Urbana-Champaign",
  "College of William and Mary": "William & Mary",
  "The Pennsylvania State University": "Pennsylvania State University-Main Campus",
  "Texas A & M University-College Station": "Texas A&M University-College Station",
  "University of Illinois at Chicago": "University of Illinois Chicago",
};

const counts = new Map();
for (const s of schools) counts.set(s.unitid, (counts.get(s.unitid) ?? 0) + 1);
const duplicates = [...counts].filter(([, n]) => n > 1);
const mismatches = [];
const missing = [];
let aliasCount = 0;

for (const s of schools) {
  const actual = institutions.get(s.unitid);
  if (!actual) {
    missing.push(s.unitid + ": " + s.name);
    continue;
  }
  const expectedName = Object.hasOwn(aliases, s.name) ? aliases[s.name] : s.name;
  if (Object.hasOwn(aliases, s.name)) aliasCount++;
  const issues = [];
  if (expectedName !== actual.name || s.scorecard_name !== actual.name || s.source_name !== s.name)
    issues.push("name '" + s.name + "' / stored Scorecard name '" + s.scorecard_name + "' vs '" + actual.name + "'");
  if (s.state !== actual.state) issues.push("state '" + s.state + "' vs '" + actual.state + "'");
  if (s.city !== actual.city) issues.push("city '" + s.city + "' vs '" + actual.city + "'");
  if (issues.length) mismatches.push(s.unitid + ": " + issues.join("; "));
}

console.log("Rows: " + schools.length);
console.log("Unique UNITIDs: " + counts.size);
console.log("Duplicate UNITIDs: " + duplicates.length);
for (const [id, n] of duplicates) console.log("  " + id + " (" + n + " rows)");
console.log("Missing UNITIDs: " + missing.length);
for (const item of missing) console.log("  " + item);
console.log("Name/state/city mismatches: " + mismatches.length);
for (const item of mismatches) console.log("  " + item);
console.log("Reviewed name aliases: " + aliasCount);

if (duplicates.length || missing.length || mismatches.length) process.exitCode = 1;
