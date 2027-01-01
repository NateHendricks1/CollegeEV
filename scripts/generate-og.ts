import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { College } from "../src/lib/college.ts";
import { sortByEarnings } from "../src/lib/ranking.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const colleges = JSON.parse(readFileSync(join(root, "data/colleges.json"), "utf8")) as College[];
const best = sortByEarnings(colleges).find(c => c.earnings4yr !== null);
if (!best || best.earnings4yr === null) throw new Error("No college earnings data available.");

const escape = (s: string) => s.replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]!);
const font = (name: string, file: string, weight: number, range = "") =>
  '@font-face{font-family:"' + name + '";src:url(data:font/woff2;base64,' +
  readFileSync(join(root, "public/fonts", file)).toString("base64") +
  ') format("woff2");font-weight:' + weight + ";" + range + "}";

const earnings = "$" + best.earnings4yr.toLocaleString("en-US");
// Geist Mono is about 0.6em wide before the negative letter spacing.
const numberSize = Math.min(88, Math.floor(430 / (earnings.length * 0.55)));

const html = '<!doctype html><html><head><meta charset="utf-8"><style>' +
  font("Instrument Sans", "instrument-sans-400.woff2", 400) +
  font("Instrument Sans", "instrument-sans-600.woff2", 600) +
  font("Geist Mono", "geist-mono-400.woff2", 400) +
  font("Geist Mono", "geist-mono-500.woff2", 500) +
  font("Narrow numeric comma", "instrument-sans-600.woff2", 500, "unicode-range:U+002C;") +
  '*{box-sizing:border-box;margin:0}' +
  'body{width:1200px;height:630px;overflow:hidden;background:#f6f5f1;color:#111;font-family:"Instrument Sans";padding:52px 64px 44px;display:flex;flex-direction:column}' +
  'header{display:flex;align-items:center;justify-content:space-between;padding-bottom:28px;border-bottom:1px solid #d6d4cb}' +
  '.brand{display:flex;align-items:center;gap:12px;font-size:32px;font-weight:600;letter-spacing:-.03em}' +
  '.brand svg{width:32px;height:32px;color:#0a7450}.accent{color:#0a7450}' +
  '.scope{font-size:20px;color:#57564f}.main{display:grid;grid-template-columns:1fr 478px;gap:44px;flex:1;min-height:0}' +
  'h1{font-size:72px;line-height:1.02;letter-spacing:-.045em;font-weight:600}' +
  '.sub{font-size:28px;line-height:1.35;color:#57564f;margin-top:26px;max-width:480px}' +
  '.figure{margin-block:54px;border-left:1px solid #d6d4cb;padding-left:44px;display:flex;flex-direction:column;justify-content:center;min-width:0}' +
  '.label{font-size:22px;color:#57564f;margin-bottom:24px}' +
  '.num{font-family:"Narrow numeric comma","Geist Mono";font-variant-numeric:tabular-nums}' +
  '.number{line-height:1;letter-spacing:-.05em;color:#0a7450;font-weight:500;white-space:nowrap}' +
  '.college{font-size:34px;line-height:1.15;font-weight:600;letter-spacing:-.025em;margin-top:30px;overflow-wrap:anywhere}' +
  '.note{font-size:20px;color:#57564f;margin-top:10px}' +
  'footer{border-top:1px solid #d6d4cb;padding-top:22px;display:flex;justify-content:space-between;font-size:18px;color:#57564f}' +
  '</style></head><body>' +
  '<header><div class="brand"><svg viewBox="0 0 20 20"><path d="M1 3h18v3H1zM1 9h12v3H1zM1 15h6v3H1z" fill="currentColor"/></svg><span>College<span class="accent">EV</span></span></div>' +
  '<div class="scope">Compare ' + colleges.length + ' U.S. colleges</div></header>' +
  '<main class="main"><section style="display:flex;flex-direction:column;justify-content:center"><h1>Is your college worth it?</h1><p class="sub">Compare cost to expected earnings after graduation.</p></section>' +
  '<section class="figure"><p class="label">Highest median earnings</p><p class="number num" style="font-size:' + numberSize + 'px">' + earnings + '</p>' +
  '<p class="college" style="font-size:' + (best.displayName.length > 28 ? 28 : 34) + 'px">' + escape(best.displayName) + '</p>' +
  '<p class="note">4 years after graduation</p></section></main>' +
  '<footer><span>Ranked by median graduate earnings</span><span>Data: U.S. Department of Education College Scorecard</span></footer></body></html>';

const require = createRequire(import.meta.url);
let playwrightPath: string | undefined;
const modules = process.env.PLAYWRIGHT_MODULE ? [process.env.PLAYWRIGHT_MODULE] : ["playwright", "playwright-core"];
for (const name of modules) {
  try {
    playwrightPath = process.env.PLAYWRIGHT_MODULE ? resolve(name) : require.resolve(name);
    break;
  } catch {
    // Try the next supported package.
  }
}
if (!playwrightPath) {
  throw new Error("Playwright not found. Install it with npm install --no-save --no-package-lock playwright-core, or set PLAYWRIGHT_MODULE to its module path.");
}

const chrome = [
  process.env.CHROME_PATH,
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
].find(c => c && existsSync(c));

const { chromium } = await import(pathToFileURL(playwrightPath).href);
const browser = await chromium.launch({
  ...(chrome ? { executablePath: chrome } : {}),
  args: process.getuid?.() === 0 ? ["--no-sandbox"] : [],
});
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.setContent(html);
  await page.evaluate(async () => {
    await document.fonts.ready;
    const number = document.querySelector<HTMLElement>(".number")!;
    let size = parseFloat(getComputedStyle(number).fontSize);
    while (number.scrollWidth > number.clientWidth && size > 20) {
      size -= 1;
      number.style.fontSize = size + "px";
    }
  });
  const png: Buffer = await page.screenshot({ type: "png" });
  if (png.readUInt32BE(16) !== 1200 || png.readUInt32BE(20) !== 630) {
    throw new Error("Generated image is not 1200×630.");
  }
  writeFileSync(join(root, "public/og.png"), png);
  console.log("Generated public/og.png: Highest median earnings · " + best.displayName + " · " + earnings);
} finally {
  await browser.close();
}
