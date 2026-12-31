import { existsSync, mkdirSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const dataPage = "https://collegescorecard.ed.gov/data/";
export const cacheDir = resolve(process.env.COLLEGEEV_CACHE_DIR || join(homedir(), ".cache", "collegeev"));

export type ScorecardFile = {
  zipPath: string;
  csvPath: string;
  fileName: string;
  releaseDate: string;
  url: string;
};

function describe(zipPath: string, url?: string): ScorecardFile {
  const fileName = basename(zipPath);
  const match = fileName.match(/^Most-Recent-Cohorts-Institution_(\d{2})(\d{2})(\d{4})\.zip$/);
  if (!match) throw new Error("Expected a file named Most-Recent-Cohorts-Institution_MMDDYYYY.zip: " + fileName);
  const releaseDate = match[3] + "-" + match[1] + "-" + match[2];
  return {
    zipPath,
    csvPath: join(cacheDir, fileName.replace(/\.zip$/, ""), "Most-Recent-Cohorts-Institution.csv"),
    fileName,
    releaseDate,
    url: url || "https://ed-public-download.scorecard.network/downloads/" + fileName,
  };
}

async function get(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Download failed (" + response.status + "): " + url);
  return response;
}

export async function fetchScorecard(options: { file?: string; refresh?: boolean } = {}): Promise<ScorecardFile> {
  let file: ScorecardFile;
  if (options.file) {
    file = describe(resolve(options.file));
    if (!existsSync(file.zipPath)) throw new Error("File not found: " + file.zipPath);
  } else {
    const html = await (await get(dataPage)).text();
    const links = [...html.matchAll(/https?:\/\/[^"'<>\s]+\/Most-Recent-Cohorts-Institution_\d{8}\.zip/g)].map((m) => m[0]);
    const candidates = links.map((url) => describe(join(cacheDir, basename(new URL(url).pathname)), url));
    candidates.sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));
    if (!candidates[0]) throw new Error("No institution download found on " + dataPage);
    file = candidates[0];
    if (options.refresh || !existsSync(file.zipPath)) {
      mkdirSync(cacheDir, { recursive: true });
      console.log("Downloading " + file.url);
      const temp = file.zipPath + ".download";
      try {
        writeFileSync(temp, new Uint8Array(await (await get(file.url)).arrayBuffer()));
        execFileSync("unzip", ["-tq", temp], { stdio: "pipe" });
        renameSync(temp, file.zipPath);
        rmSync(file.csvPath, { force: true });
      } finally {
        rmSync(temp, { force: true });
      }
    }
  }
  if (!existsSync(file.csvPath) || options.file || options.refresh) {
    const dir = join(cacheDir, file.fileName.replace(/\.zip$/, ""));
    mkdirSync(dir, { recursive: true });
    const temp = file.csvPath + ".tmp";
    try {
      writeFileSync(temp, execFileSync("unzip", ["-p", file.zipPath, "Most-Recent-Cohorts-Institution.csv"], {
        maxBuffer: 512 * 1024 * 1024,
      }));
      renameSync(temp, file.csvPath);
    } finally {
      rmSync(temp, { force: true });
    }
  }
  return file;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const file = await fetchScorecard({ refresh: process.argv.includes("--refresh") });
  console.log(file.csvPath);
}
