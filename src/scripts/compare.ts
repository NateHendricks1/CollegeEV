import type { College } from "../lib/college.ts";
import { createCombobox } from "./combobox.ts";
import { enhanceMajorSelect, type MajorSelect } from "./major-select.ts";
import { readMajorParam } from "../lib/major-ids.ts";

const DEFAULT_COMPARE: readonly string[] = [
  "mit",
  "stanford-university",
  // TODO: Replace Georgia Tech once UT Dallas (not currently among the 100 colleges) is added, or choose another third college.
  "georgia-tech",
];

type Residency = "in" | "out";
type Reason = "suppressed" | "not-reported";
type Listed = College & { slug: string };

interface MajorData {
  ids: number[];
  majors: { id: string; name: string; kind: "major" | "area"; earnings: (number | null)[]; missing: (Reason | null)[]; debt: (number | null)[]; debtMissing: (Reason | null)[] }[];
}

interface Metrics {
  earnings: number | null;
  earningsReason: Reason | null;
  debt: number | null;
  debtReason: Reason | null;
  rank: number | null;
  cost: number | null;
  payback: number | null;
}

const source = document.getElementById("compare-data");
const app = document.querySelector<HTMLElement>(".compare-app");

if (source && app) {
  const colleges = JSON.parse(source.textContent || "[]") as Listed[];
  const bySlug = new Map(colleges.map(c => [c.slug, c]));
  // Penn State University Park was renamed Penn State University. Old shared comparison URLs still resolve.
  const pennState = colleges.find(c => c.id === 214777);
  if (pennState) bySlug.set("penn-state-university-park", pennState);
  const search = document.getElementById("compare-search") as HTMLInputElement;
  const majorSelect = document.getElementById("compare-major") as HTMLSelectElement;
  const limitNote = document.getElementById("compare-limit") as HTMLParagraphElement;
  const status = document.getElementById("compare-status") as HTMLParagraphElement;
  const empty = document.getElementById("compare-empty") as HTMLDivElement;
  const board = document.getElementById("compare-board") as HTMLDivElement;
  const residencyButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-residency]")];
  const collator = new Intl.Collator("en-US", { sensitivity: "base" });
  const money = (n: number) => "$" + n.toLocaleString("en-US");

  let selected: Listed[] = [];
  let usingDefault = true;
  let res: Residency = "out";
  let majorId = "";
  let majorData: MajorData | null = null;
  let majorPromise: Promise<void> | null = null;

  function loadMajors(): Promise<void> {
    if (!majorPromise) {
      majorPromise = fetch("/data/majors.json")
        .then(r => { if (!r.ok) throw new Error("majors " + r.status); return r.json(); })
        .then((d: MajorData) => { majorData = d; })
        .catch(() => { majorData = null; majorPromise = null; });
    }
    return majorPromise;
  }

  function currentMajor() {
    if (!majorId || !majorData) return null;
    return majorData.majors.find(m => m.id === majorId) ?? null;
  }

  function readURL() {
    const p = new URLSearchParams(window.location.search);
    usingDefault = !p.has("c");
    const slugs = usingDefault ? [...DEFAULT_COMPARE] : (p.get("c") || "").split(",").map(s => s.trim()).filter(Boolean);
    const next: Listed[] = [];
    for (const slug of slugs) {
      const college = bySlug.get(slug);
      if (college && !next.some(c => c.slug === college.slug) && next.length < 3) next.push(college);
    }
    selected = next;
    res = p.get("res") === "in" ? "in" : "out";
    majorId = readMajorParam(p);
  }

  function writeURL() {
    const p = new URLSearchParams();
    // An empty c= records that the visitor removed every college; no c= loads the default comparison.
    if (!usingDefault) p.set("c", selected.map(c => c.slug).join(","));
    if (res === "in") p.set("res", "in");
    if (majorId) p.set("major", majorId);
    const query = p.toString();
    window.history.replaceState(null, "", window.location.pathname + (query ? "?" + query.replace(/%2C/g, ",") : ""));
  }

  function metricsForAll(): Map<number, Metrics> {
    const major = currentMajor();
    const out = res === "out";
    const metrics = new Map<number, Metrics>();
    for (const c of colleges) {
      const cost = out ? c.costOutOfState : c.costInState;
      let earnings = c.earnings4yr;
      let earningsReason: Reason | null = c.missing.MD_EARN_WNE_4YR ?? null;
      let debt = c.medianDebt;
      let debtReason: Reason | null = c.missing.GRAD_DEBT_MDN ?? null;
      if (major && majorData) {
        const i = majorData.ids.indexOf(c.id);
        earnings = i >= 0 ? major.earnings[i] ?? null : null;
        earningsReason = earnings === null ? ((i >= 0 ? major.missing[i] : null) ?? "not-reported") : null;
        debt = i >= 0 ? major.debt[i] ?? null : null;
        debtReason = debt === null ? ((i >= 0 ? major.debtMissing[i] : null) ?? "not-reported") : null;
      }
      const payback = cost !== null && earnings !== null && earnings > 0 ? 4 * cost / earnings : null;
      metrics.set(c.id, {
        earnings, earningsReason, debt, debtReason, cost, payback,
        rank: major ? null : (out ? c.rank : c.inStateRank),
      });
    }
    if (major) {
      const ranked = colleges.filter(c => metrics.get(c.id)!.payback !== null).sort((a, b) =>
        metrics.get(a.id)!.payback! - metrics.get(b.id)!.payback! ||
        (metrics.get(b.id)!.earnings ?? 0) - (metrics.get(a.id)!.earnings ?? 0) ||
        collator.compare(a.displayName, b.displayName) || a.id - b.id,
      );
      ranked.forEach((c, i) => { metrics.get(c.id)!.rank = i + 1; });
    }
    return metrics;
  }

  function node(tag: string, className = "", text?: string): HTMLElement {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function missing(reasons: (string | null | undefined)[]): HTMLElement {
    const label = reasons.includes("suppressed") ? "Suppressed for privacy" : "Not reported";
    const n = node("span", "missing-value");
    n.title = label;
    const dash = node("span", "num", "—");
    dash.setAttribute("aria-hidden", "true");
    n.append(dash, " ", node("span", "", label));
    return n;
  }

  function costReasons(c: Listed): (Reason | undefined)[] {
    const living = c.livingArrangement === "off-campus"
      ? ["ROOMBOARD_OFF", "OTHEREXPENSE_OFF"]
      : c.livingArrangement === null
        ? ["ROOMBOARD_ON", "OTHEREXPENSE_ON", "ROOMBOARD_OFF", "OTHEREXPENSE_OFF"]
        : ["ROOMBOARD_ON", "OTHEREXPENSE_ON"];
    return [res === "out" ? "TUITIONFEE_OUT" : "TUITIONFEE_IN", "BOOKSUPPLY", ...living].map(f => c.missing[f]);
  }

  function bestIndexes(values: (number | null)[], mode: "min" | "max"): Set<number> {
    const present = values.map((v, i) => ({ v, i })).filter((x): x is { v: number; i: number } => x.v !== null);
    if (present.length < 2) return new Set();
    const target = mode === "min" ? Math.min(...present.map(x => x.v)) : Math.max(...present.map(x => x.v));
    return new Set(present.filter(x => x.v === target).map(x => x.i));
  }

  function labelEl(full: string, short = full): HTMLElement {
    const label = node("div", "compare-label");
    label.append(node("span", "full-label", full), node("span", "short-label", short));
    return label;
  }

  function row(full: string, cells: HTMLElement[], short = full): HTMLElement {
    const wrap = node("div", "compare-row");
    const grid = node("div", "compare-cells");
    grid.append(...cells);
    wrap.append(labelEl(full, short), grid);
    return wrap;
  }

  function section(title: string, rows: HTMLElement[]): HTMLElement {
    const s = node("section", "compare-section");
    // On mobile, repeat the college names so each section is readable after the cards scroll out of view.
    const names = node("div", "compare-cells compare-section-names");
    for (const c of selected) names.append(node("div", "compare-cell", c.displayName));
    s.append(node("h2", "", title), names, ...rows);
    return s;
  }

  function moneyCell(value: number | null, reasons: (string | null | undefined)[], best: boolean): HTMLElement {
    const cell = node("div", "compare-cell" + (best ? " is-best" : ""));
    if (value === null) cell.append(missing(reasons));
    else cell.append(node("span", "num", money(value)));
    if (best) cell.append(node("span", "sr-only", " Best of the compared colleges."));
    return cell;
  }

  function render() {
    const major = currentMajor();
    const full = selected.length >= 3;
    search.disabled = full;
    limitNote.hidden = !full;
    search.placeholder = full ? "Three colleges selected" : "Search by name";
    for (const b of residencyButtons) b.setAttribute("aria-pressed", String(b.dataset.residency === res));
    if (majorSelect.value !== majorId) majorSelect.value = majorId;
    majorPicker?.sync();

    const waiting = !!majorId && !majorData;
    if (waiting) {
      status.textContent = "Loading major data…";
    } else if (majorId && majorData && !major) {
      status.textContent = "That major is not in the list. Showing all majors.";
    } else {
      status.textContent = "";
    }

    empty.hidden = selected.length > 0;
    board.hidden = selected.length === 0;
    if (!selected.length) {
      board.replaceChildren();
      return;
    }

    const metrics = metricsForAll();
    const paybacks = colleges.map(c => metrics.get(c.id)!.payback).filter((v): v is number => v !== null);
    const scale = paybacks.length ? Math.max(...paybacks) : 0;
    const cols = selected.length;
    const selectionKey = selected.map(c => c.slug).join(",");
    const previousScroll = board.dataset.selection === selectionKey ? (board.querySelector<HTMLElement>(".compare-strip")?.scrollLeft ?? 0) : 0;
    board.dataset.selection = selectionKey;
    board.style.setProperty("--cols", String(cols));
    board.toggleAttribute("data-single", cols === 1);
    board.replaceChildren();

    const vals = selected.map(c => metrics.get(c.id)!);
    const residencyLabel = res === "out" ? "Out-of-state" : "In-state";
    const heads = node("div", "compare-heads");
    const cardPaybackBest = bestIndexes(vals.map(v => waiting ? null : v.payback), "min");
    const cardEarnBest = bestIndexes(vals.map(v => waiting ? null : v.earnings), "max");
    const cardCostBest = bestIndexes(vals.map(v => v.cost), "min");
    const cardDebtBest = bestIndexes(vals.map(v => waiting ? null : v.debt), "min");

    selected.forEach((c, i) => {
      const v = vals[i]!;
      const head = node("article", "compare-head");
      const top = node("div", "compare-card-top");
      const actions = node("div", "compare-card-actions");
      const rank = node("span", "compare-rank");
      if (waiting) {
        rank.textContent = "Loading…";
      } else if (v.rank !== null) {
        rank.append(node("span", "num", "#" + v.rank), " among the " + colleges.length);
      } else {
        rank.textContent = "Unranked";
      }
      const remove = node("button", "compare-remove", "×") as HTMLButtonElement;
      remove.type = "button";
      remove.setAttribute("aria-label", "Remove " + c.displayName);
      remove.title = "Remove " + c.displayName;
      remove.addEventListener("click", () => {
        const removedIndex = selected.findIndex(x => x.slug === c.slug);
        selected = selected.filter(x => x.slug !== c.slug);
        usingDefault = false;
        writeURL();
        render();
        const remaining = [...board.querySelectorAll<HTMLButtonElement>(".compare-remove")];
        const nextRemove = remaining[Math.min(removedIndex, remaining.length - 1)];
        if (nextRemove) nextRemove.focus();
        else search.focus();
      });
      actions.append(rank, remove);
      const title = node("h2", "", c.displayName);
      title.id = "compare-college-" + c.id;
      head.setAttribute("aria-labelledby", title.id);
      const kind = c.control === 1 ? "Public" : c.control === 2 || c.control === 3 ? "Private" : "Type not reported";
      top.append(actions, title, node("p", "compare-card-location", c.city + ", " + c.state + " · " + kind));

      const hero = node("div", "compare-card-hero" + (cardPaybackBest.has(i) ? " is-best" : ""));
      hero.append(node("p", "compare-card-kicker", "Payback · " + residencyLabel));
      if (waiting) {
        hero.append(node("p", "compare-card-missing", "Loading major data…"));
      } else if (v.payback === null) {
        const m = node("div", "compare-card-missing");
        m.append(missing([v.earningsReason, ...costReasons(c)]));
        hero.append(m);
      } else {
        const value = node("p", "compare-card-payback");
        value.append(node("span", "num", v.payback.toFixed(1)), node("span", "compare-card-unit", "years"));
        hero.append(value);
      }

      const stats = node("dl", "compare-card-stats");
      const stat = (label: string, value: number | null, reasons: (Reason | null | undefined)[], best: boolean, loading = false) => {
        const item = node("div", "compare-card-stat" + (best ? " is-best" : ""));
        const dd = node("dd");
        if (loading) dd.textContent = "Loading…";
        else if (value === null) dd.append(missing(reasons));
        else dd.append(node("span", "num", money(value)));
        if (best) dd.append(node("span", "sr-only", " Best of the compared colleges."));
        item.append(node("dt", "", label), dd);
        stats.append(item);
      };
      stat(major ? major.name + " earnings" : "Median earnings", v.earnings, [v.earningsReason], cardEarnBest.has(i), waiting);
      stat("Annual cost", v.cost, costReasons(c), cardCostBest.has(i));
      stat(major ? (major.kind === "area" ? "Area debt" : "Program debt") : "Median debt", v.debt, [v.debtReason], cardDebtBest.has(i), waiting);
      head.append(top, hero, stats);
      heads.append(head);
    });
    board.append(heads);

    const rankBest = bestIndexes(vals.map(v => v.rank), "min");
    const paybackBest = bestIndexes(vals.map(v => v.payback), "min");
    const rankCells = selected.map((c, i) => {
      const v = vals[i]!;
      const cell = node("div", "compare-cell" + (rankBest.has(i) ? " is-best" : ""));
      if (v.rank === null) {
        const dash = node("span", "num", "—");
        dash.setAttribute("aria-hidden", "true");
        cell.append(dash, node("span", "sr-only", "Unranked"));
      } else {
        cell.append(node("span", "num", String(v.rank)));
      }
      if (rankBest.has(i)) cell.append(node("span", "sr-only", " Best of the compared colleges."));
      return cell;
    });
    const paybackCells = selected.map((c, i) => {
      const v = vals[i]!;
      const cell = node("div", "compare-cell" + (paybackBest.has(i) ? " is-best" : ""));
      if (v.payback === null) {
        cell.append(missing([v.earningsReason, ...costReasons(c)]));
      } else {
        const wrap = node("div", "compare-payback");
        const track = node("span", "payback-track");
        track.setAttribute("aria-hidden", "true");
        const bar = node("span", "payback-bar");
        bar.style.width = (scale > 0 ? Math.max(0, v.payback / scale * 100) : 0).toFixed(2) + "%";
        track.append(bar);
        const value = node("span", "payback-value num", v.payback.toFixed(1));
        value.append(node("span", "sr-only", " years"));
        wrap.append(value, track);
        cell.append(wrap);
      }
      if (paybackBest.has(i)) cell.append(node("span", "sr-only", " Best of the compared colleges."));
      return cell;
    });
    board.append(section("Payback", [
      row("Rank among the 100", rankCells, "Rank"),
      row("Payback (years)", paybackCells, "Years"),
    ]));

    const earnBest = bestIndexes(vals.map(v => v.earnings), "max");
    const earnLabel = major ? major.name + " earnings" : "Median earnings";
    board.append(section("Earnings", [
      row(earnLabel, selected.map((c, i) => moneyCell(vals[i]!.earnings, [vals[i]!.earningsReason], earnBest.has(i))), major ? major.name : "Median"),
    ]));

    const tuition = selected.map(c => res === "out" ? c.tuitionOutOfState : c.tuitionInState);
    const books = selected.map(c => c.books);
    const room = selected.map(c => c.roomBoard);
    const other = selected.map(c => c.otherExpenses);
    const annual = vals.map(v => v.cost);
    const four = annual.map(v => v === null ? null : v * 4);
    const tuitionReason = selected.map(c => c.missing[res === "out" ? "TUITIONFEE_OUT" : "TUITIONFEE_IN"]);
    const booksReason = selected.map(c => c.missing.BOOKSUPPLY);
    const roomReason = selected.map(c => c.missing[c.livingArrangement === "off-campus" ? "ROOMBOARD_OFF" : "ROOMBOARD_ON"]);
    const otherReason = selected.map(c => c.missing[c.livingArrangement === "off-campus" ? "OTHEREXPENSE_OFF" : "OTHEREXPENSE_ON"]);

    const costCells = (values: (number | null)[], reasons: (Reason | undefined)[][]) => {
      const best = bestIndexes(values, "min");
      return values.map((v, i) => moneyCell(v, reasons[i]!, best.has(i)));
    };
    const roomCells = costCells(room, roomReason.map(r => [r]));
    roomCells.forEach((cell, i) => {
      if (selected[i]!.livingArrangement === "off-campus") cell.append(node("span", "compare-note", "Off-campus"));
    });

    board.append(section("Cost · " + residencyLabel, [
      row("Tuition and fees", costCells(tuition, tuitionReason.map(r => [r])), "Tuition"),
      row("Books and supplies", costCells(books, booksReason.map(r => [r])), "Books"),
      row("Room and board", roomCells, "Room & board"),
      row("Other expenses", costCells(other, otherReason.map(r => [r])), "Other"),
      row("Annual full cost", costCells(annual, selected.map(c => costReasons(c))), "Annual"),
      row("4-year full cost", costCells(four, selected.map(c => costReasons(c))), "4-year"),
    ]));

    const debtBest = bestIndexes(vals.map(v => v.debt), "min");
    const debtLabel = major ? (major.kind === "area" ? "Area debt" : "Program debt") : "Median debt";
    board.append(section("Debt", [
      row(debtLabel, selected.map((c, i) => moneyCell(vals[i]!.debt, [vals[i]!.debtReason], debtBest.has(i)))),
    ]));

    board.append(section("College", [
      row("Type", selected.map(c => {
        const cell = node("div", "compare-cell");
        cell.textContent = c.control === 1 ? "Public" : c.control === 2 || c.control === 3 ? "Private" : "Not reported";
        return cell;
      })),
      row("Location", selected.map(c => {
        const cell = node("div", "compare-cell");
        cell.textContent = c.city + ", " + c.state;
        return cell;
      })),
    ]));

    // Cards and detail rows share one horizontal scroller on mobile, so their columns always stay aligned.
    const strip = node("div", "compare-strip");
    const track = node("div", "compare-track");
    track.append(...stripChildren());
    strip.append(track);
    if (cols > 1) {
      const hint = node("p", "compare-swipe", "Swipe sideways to see all " + cols + " colleges →");
      board.append(hint);
      strip.setAttribute("role", "region");
      strip.setAttribute("aria-label", "College comparison cards and details");
      strip.tabIndex = 0;
    }
    board.append(strip);
    strip.scrollLeft = previousScroll;

    function stripChildren(): Element[] {
      return [...board.children];
    }
  }

  const byId = new Map(colleges.map(c => [String(c.id), c]));
  const combobox = createCombobox({
    input: search,
    list: document.getElementById("compare-options")!,
    emptyText: "No matching colleges",
    getOptions: () => colleges
      .filter(c => !selected.some(s => s.slug === c.slug))
      .map(c => ({ id: String(c.id), label: c.displayName, detail: c.city + ", " + c.state, keywords: c.name })),
    onSelect: option => {
      const c = byId.get(option.id);
      if (!c || selected.length >= 3 || selected.some(s => s.slug === c.slug)) return;
      selected = [...selected, c];
      usingDefault = false;
      writeURL();
      render();
      if (selected.length < 3) search.focus();
    },
  });

  for (const b of residencyButtons) {
    b.addEventListener("click", () => {
      res = b.dataset.residency === "in" ? "in" : "out";
      writeURL();
      render();
    });
  }

  majorSelect.addEventListener("focus", () => { loadMajors(); }, { once: true });
  const majorPicker: MajorSelect = enhanceMajorSelect(majorSelect, loadMajors);
  majorSelect.addEventListener("change", () => {
    majorId = majorSelect.value;
    writeURL();
    if (majorId && !majorData) loadMajors().then(() => render());
    else render();
  });

  document.querySelectorAll<HTMLButtonElement>("[data-suggest]").forEach(button => {
    button.addEventListener("click", () => {
      selected = (button.dataset.suggest || "").split(",").map(slug => bySlug.get(slug)).filter((c): c is Listed => !!c).slice(0, 3);
      usingDefault = false;
      writeURL();
      render();
    });
  });

  window.addEventListener("popstate", () => {
    readURL();
    if (majorId && !majorData) loadMajors().then(() => render());
    else render();
  });

  readURL();
  document.querySelectorAll<HTMLElement>("[data-enhanced]").forEach(n => { n.hidden = false; });
  if (majorId) loadMajors().then(() => render());
  else render();
}
