import { withBase } from "../lib/base.ts";
import type { College } from "../lib/college.ts";
import { earningsRanks } from "../lib/ranking.ts";
import { createCombobox } from "./combobox.ts";
import { enhanceMajorSelect, type MajorSelect } from "./major-select.ts";
import { readMajorParam } from "../lib/major-ids.ts";

const DEFAULT_COMPARE: readonly string[] = [
  "mit",
  "stanford-university",
  "ut-dallas",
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
  const majorSelect = document.getElementById("compare-major") as HTMLSelectElement;
  const status = document.getElementById("compare-status") as HTMLParagraphElement;
  const board = document.getElementById("compare-board") as HTMLDivElement;
  const residencyButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-residency]")];
  const collator = new Intl.Collator("en-US", { sensitivity: "base" });
  const money = (n: number) => "$" + n.toLocaleString("en-US");

  let slots: (Listed | null)[] = [null, null, null];
  let usingDefault = true;
  let res: Residency = "out";
  let majorId = "";
  let majorData: MajorData | null = null;
  let majorPromise: Promise<void> | null = null;

  function loadMajors(): Promise<void> {
    if (!majorPromise) {
      majorPromise = fetch(withBase("/data/majors.json"))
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
    const separate = p.has("a") || p.has("b");
    usingDefault = !separate && !p.has("c");
    const raw = usingDefault ? [...DEFAULT_COMPARE]
      : separate ? ["a", "b", "c"].map(k => (p.get(k) || "").trim())
      : (p.get("c") || "").split(",").map(s => s.trim());
    const next: (Listed | null)[] = [null, null, null];

    if (!separate && !usingDefault) {
      // Preserve empty positions in new links. Older links only contained valid college slugs.
      let trailingValid = false;
      for (let i = 3; i < raw.length; i++) if (bySlug.has(raw[i]!)) trailingValid = true;
      const hasInvalid = raw.slice(0, 3).some(slug => slug !== "" && !bySlug.has(slug));
      if (trailingValid || hasInvalid) {
        const legacy: Listed[] = [];
        for (const slug of raw.filter(Boolean)) {
          const college = bySlug.get(slug);
          if (college && !legacy.some(c => c.slug === college.slug) && legacy.length < 3) legacy.push(college);
        }
        legacy.forEach((college, i) => { next[i] = college; });
      } else {
        raw.slice(0, 3).forEach((slug, i) => {
          const college = bySlug.get(slug);
          if (college && !next.some(c => c?.slug === college.slug)) next[i] = college;
        });
      }
    } else {
      raw.slice(0, 3).forEach((slug, i) => {
        const college = bySlug.get(slug);
        if (college && !next.some(c => c?.slug === college.slug)) next[i] = college;
      });
    }
    slots = next;
    res = p.get("res") === "in" ? "in" : "out";
    majorId = readMajorParam(p);
  }

  function writeURL() {
    const p = new URLSearchParams();
    // Trailing empty slots are unnecessary except when every slot is empty.
    if (!usingDefault) {
      const values = slots.map(c => c?.slug ?? "");
      while (values.length > 1 && values[values.length - 1] === "") values.pop();
      p.set("c", values.join(","));
    }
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
      // Always use the institution-level median debt (GRAD_DEBT_MDN).
      const debt = c.medianDebt;
      const debtReason: Reason | null = c.missing.GRAD_DEBT_MDN ?? null;
      if (major && majorData) {
        const i = majorData.ids.indexOf(c.id);
        earnings = i >= 0 ? major.earnings[i] ?? null : null;
        earningsReason = earnings === null ? ((i >= 0 ? major.missing[i] : null) ?? "not-reported") : null;
      }
      const payback = cost !== null && earnings !== null && earnings > 0 ? 4 * cost / earnings : null;
      metrics.set(c.id, {
        earnings, earningsReason, debt, debtReason, cost, payback,
        rank: null,
      });
    }
    const ranks = earningsRanks(colleges, c => metrics.get(c.id)!.earnings);
    for (const c of colleges) metrics.get(c.id)!.rank = ranks.get(c.id) ?? null;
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

  function detailRow(full: string, cells: HTMLElement[], short = full): HTMLElement {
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
    for (const c of slots) names.append(node("div", "compare-cell", c?.displayName ?? "Empty slot"));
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

  const byId = new Map(colleges.map(c => [String(c.id), c]));
  const sortedColleges = [...colleges].sort((a, b) => collator.compare(a.displayName, b.displayName));
  let restoringFocus = false;

  function changed(index: number, message: string) {
    usingDefault = false;
    writeURL();
    render();
    const picker = pickers[index]!;
    restoringFocus = true;
    picker.input.focus({ preventScroll: true });
    restoringFocus = false;
    picker.combobox.close();
    const live = document.getElementById("compare-selection-status");
    if (live) live.textContent = message;
  }

  const pickers = [0, 1, 2].map(index => {
    const wrap = node("div", "compare-picker");
    const label = node("label", "", "College " + (index + 1)) as HTMLLabelElement;
    const input = document.createElement("input");
    input.type = "text";
    input.id = "compare-slot-" + (index + 1);
    input.placeholder = "Choose or search colleges";
    input.setAttribute("aria-haspopup", "listbox");
    input.setAttribute("spellcheck", "false");
    input.setAttribute("autocapitalize", "off");
    input.setAttribute("autocorrect", "off");
    input.setAttribute("enterkeyhint", "done");
    label.htmlFor = input.id;

    const field = node("div", "compare-field");
    const clear = node("button", "compare-clear", "×") as HTMLButtonElement;
    clear.type = "button";
    const chevron = node("span", "compare-chevron");
    chevron.setAttribute("aria-hidden", "true");
    chevron.innerHTML = '<svg viewBox="0 0 12 12" focusable="false"><path d="M2 4.5 6 8l4-3.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';

    const list = document.createElement("ul");
    list.id = input.id + "-options";
    list.className = "combobox-list compare-options";
    list.hidden = true;
    list.setAttribute("aria-label", "Colleges for slot " + (index + 1));
    const usePopover = typeof list.showPopover === "function";
    if (usePopover) list.setAttribute("popover", "manual");
    field.append(input, clear, chevron, list);
    wrap.append(label, field);

    // The mobile comparison scrolls horizontally; the top layer keeps dropdowns from being clipped.
    function position() {
      if (list.hidden || !usePopover) return;
      if (!list.isConnected) return;
      if (!list.matches(":popover-open")) list.showPopover();
      const rect = input.getBoundingClientRect();
      const vv = window.visualViewport;
      const top = vv ? vv.offsetTop : 0;
      const bottom = top + (vv ? vv.height : window.innerHeight);
      const below = bottom - rect.bottom - 12;
      const above = rect.top - top - 12;
      const desired = Math.min(320, (bottom - top) * 0.55);
      const up = below < Math.min(desired, list.scrollHeight + 2, 240) && above > below;
      const maxHeight = Math.max(80, Math.min(desired, up ? above : below));
      const width = Math.min(Math.max(rect.width, 240), document.documentElement.clientWidth - 16);
      const left = Math.max(8, Math.min(rect.left, document.documentElement.clientWidth - width - 8));
      list.style.width = width + "px";
      list.style.left = left + "px";
      list.style.maxHeight = Math.floor(maxHeight) + "px";
      list.style.top = up ? "auto" : (rect.bottom + 4) + "px";
      list.style.bottom = up ? (window.innerHeight - rect.top + 4) + "px" : "auto";
    }

    const observer = new MutationObserver(() => {
      if (!usePopover) return;
      if (list.hidden) {
        if (list.matches(":popover-open")) list.hidePopover();
      } else position();
    });
    observer.observe(list, { attributes: true, attributeFilter: ["hidden"] });

    const combobox = createCombobox({
      input,
      list,
      limit: Infinity,
      emptyText: "No matching colleges",
      clearOnSelect: false,
      selectedText: () => slots[index]?.displayName ?? "",
      getOptions: () => sortedColleges.map(c => {
        const other = slots.findIndex((s, i) => i !== index && s?.slug === c.slug);
        return {
          id: String(c.id),
          label: c.displayName,
          detail: c.city + ", " + c.state + (other >= 0 ? " · In slot " + (other + 1) + (slots[index] ? " — select to swap" : "") : ""),
          keywords: c.name,
        };
      }),
      onOpen: position,
      onSelect: option => {
        const c = byId.get(option.id);
        if (!c) return;
        const other = slots.findIndex((s, i) => i !== index && s?.slug === c.slug);
        if (other >= 0) slots[other] = slots[index] ?? null;
        slots[index] = c;
        changed(index, "College " + (index + 1) + ": " + c.displayName + (other >= 0 ? ". Slots " + (index + 1) + " and " + (other + 1) + " updated." : "."));
      },
    });

    wrap.addEventListener("focus", e => {
      if (restoringFocus) e.stopImmediatePropagation();
    }, true);

    clear.addEventListener("pointerdown", e => e.preventDefault());
    clear.addEventListener("click", () => {
      slots[index] = null;
      changed(index, "College " + (index + 1) + " cleared.");
    });
    chevron.addEventListener("mousedown", e => e.preventDefault());
    chevron.addEventListener("click", () => {
      if (combobox.isOpen()) combobox.close();
      else if (document.activeElement === input) combobox.open();
      else input.focus();
    });

    function sync() {
      combobox.close();
      const c = slots[index];
      clear.hidden = !c;
      chevron.hidden = !!c;
      clear.setAttribute("aria-label", c ? "Clear college " + (index + 1) + ", " + c.displayName : "Clear college " + (index + 1));
      clear.title = "Clear college " + (index + 1);
      input.value = c?.displayName ?? "";
    }

    const reposition = () => { if (combobox.isOpen()) position(); };
    window.addEventListener("resize", reposition);
    window.visualViewport?.addEventListener("resize", reposition);
    window.addEventListener("scroll", e => {
      if (e.target !== list) reposition();
    }, true);

    return { wrap, input, combobox, sync };
  });

  function render() {
    const activeElement = document.activeElement;
    const focused = pickers.findIndex(p => p.input === activeElement);
    const previousScroll = board.querySelector<HTMLElement>(".compare-strip")?.scrollLeft ?? 0;

    const major = currentMajor();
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

    // Detail calculations skip empty slots; their rendered cells are restored to the original columns.
    const selected = slots.filter((c): c is Listed => c !== null);
    const expand = (cells: HTMLElement[]): HTMLElement[] => {
      let index = 0;
      return slots.map(c => {
        if (c) return cells[index++]!;
        const cell = node("div", "compare-cell compare-cell-empty", "—");
        cell.setAttribute("aria-label", "No college selected");
        return cell;
      });
    };
    const row = (full: string, cells: HTMLElement[], short = full): HTMLElement => detailRow(full, expand(cells), short);

    board.hidden = false;
    const metrics = metricsForAll();
    const scale = Math.max(0, ...colleges.map(c => metrics.get(c.id)!.earnings ?? 0));
    const cols = 3;
    board.style.setProperty("--cols", String(cols));
    board.replaceChildren();

    const vals = selected.map(c => metrics.get(c.id)!);
    const residencyLabel = res === "out" ? "Out-of-state" : "In-state";
    const heads = node("div", "compare-heads");
    const cardPaybackBest = bestIndexes(vals.map(v => waiting ? null : v.payback), "min");
    const cardEarnBest = bestIndexes(vals.map(v => waiting ? null : v.earnings), "max");
    const cardCostBest = bestIndexes(vals.map(v => v.cost), "min");
    const cardDebtBest = bestIndexes(vals.map(v => waiting ? null : v.debt), "min");

    const cardList: HTMLElement[] = [];
    selected.forEach((c, i) => {
      const v = vals[i]!;
      const head = node("article", "compare-head");
      const top = node("div", "compare-card-top");
      const actions = node("div", "compare-card-actions");
      const rank = node("span", "compare-rank");
      if (waiting) {
        rank.textContent = "Loading…";
      } else if (v.rank !== null) {
        rank.append(node("span", "num", "#" + v.rank), " in earnings");
        rank.title = "Earnings rank out of " + colleges.length + " colleges";
      } else {
        rank.textContent = "Unranked";
      }
      actions.append(rank);
      const title = node("h2", "", c.displayName);
      title.id = "compare-college-" + c.id;
      head.setAttribute("aria-labelledby", title.id);
      const kind = c.control === 1 ? "Public" : c.control === 2 || c.control === 3 ? "Private" : "Type not reported";
      top.append(actions, title, node("p", "compare-card-location", c.city + ", " + c.state + " · " + kind));

      const hero = node("div", "compare-card-hero" + (cardEarnBest.has(i) ? " is-best" : ""));
      if (waiting) {
        hero.append(node("p", "compare-card-missing", "Loading major data…"));
      } else if (v.earnings === null) {
        const m = node("div", "compare-card-missing");
        m.append(missing([v.earningsReason]));
        hero.append(m);
      } else {
        const value = node("p", "compare-card-earnings");
        value.append(node("span", "num", money(v.earnings)));
        if (cardEarnBest.has(i)) value.append(node("span", "sr-only", " Best of the compared colleges."));
        hero.append(value);
      }
      hero.append(node("p", "compare-card-kicker", (major ? major.name + " earnings" : "Median earnings") + " · 4 yrs after graduation"));
      if (cardEarnBest.has(i)) hero.append(node("p", "compare-card-best-label", "Highest earnings"));

      const stats = node("dl", "compare-card-stats");
      const stat = (label: string, value: number | null, reasons: (Reason | null | undefined)[], best: boolean, loading = false, format: (n: number) => string = money) => {
        const item = node("div", "compare-card-stat" + (best ? " is-best" : ""));
        const dd = node("dd");
        if (loading) dd.textContent = "Loading…";
        else if (value === null) dd.append(missing(reasons));
        else dd.append(node("span", "num", format(value)));
        if (best) dd.append(node("span", "sr-only", " Best of the compared colleges."));
        item.append(node("dt", "", label), dd);
        stats.append(item);
      };
      stat("Annual cost", v.cost, costReasons(c), cardCostBest.has(i));
      stat("Median debt", v.debt, [v.debtReason], cardDebtBest.has(i), waiting);
      stat("Payback", v.payback, [v.earningsReason, ...costReasons(c)], cardPaybackBest.has(i), waiting, n => n.toFixed(1) + " yrs");
      head.append(top, hero, stats);
      // Cards are attached to their slots below.
      cardList.push(head);
    });
    let cardIndex = 0;
    slots.forEach((c, i) => {
      const slot = node("div", "compare-slot");
      const picker = pickers[i]!;
      picker.sync();
      slot.append(picker.wrap);
      if (c) {
        slot.append(cardList[cardIndex++]!);
      } else {
        const emptyCard = node("article", "compare-slot-empty");
        emptyCard.setAttribute("aria-label", "College " + (i + 1) + ": no college selected");
        emptyCard.append(
          node("p", "compare-slot-empty-title", "No college selected"),
          node("p", "compare-slot-empty-text", "Choose a college from the picker above to compare it here."),
        );
        const choose = node("button", "compare-choose", "Choose a college") as HTMLButtonElement;
        choose.type = "button";
        choose.setAttribute("aria-label", "Choose college " + (i + 1));
        choose.addEventListener("click", () => {
          picker.input.focus();
          picker.combobox.open();
        });
        emptyCard.append(choose);
        slot.append(emptyCard);
      }
      heads.append(slot);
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
        const value = node("span", "num", v.payback.toFixed(1));
        value.append(node("span", "sr-only", " years"));
        cell.append(value);
      }
      if (paybackBest.has(i)) cell.append(node("span", "sr-only", " Best of the compared colleges."));
      return cell;
    });
    const details = document.createDocumentFragment();
    const earnBest = bestIndexes(vals.map(v => waiting ? null : v.earnings), "max");
    const earnLabel = major ? major.name + " earnings" : "Median earnings";
    const earnCells = selected.map((c, i) => {
      const v = vals[i]!;
      const cell = node("div", "compare-cell compare-detail-earnings" + (earnBest.has(i) ? " is-best" : ""));
      if (v.earnings === null) {
        cell.append(missing([v.earningsReason]));
      } else {
        const wrap = node("div", "compare-earnings");
        const track = node("span", "payback-track");
        track.setAttribute("aria-hidden", "true");
        const bar = node("span", "payback-bar");
        bar.style.width = (scale > 0 ? Math.max(0, v.earnings / scale * 100) : 0).toFixed(2) + "%";
        track.append(bar);
        wrap.append(node("span", "num", money(v.earnings)), track);
        cell.append(wrap);
      }
      if (earnBest.has(i)) cell.append(node("span", "sr-only", " Best of the compared colleges."));
      return cell;
    });
    details.append(section("Earnings", [
      row(earnLabel, earnCells, "Earnings"),
      row("Rank in earnings", rankCells, "Rank"),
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

    details.append(section("Cost · " + residencyLabel, [
      row("Tuition and fees", costCells(tuition, tuitionReason.map(r => [r])), "Tuition"),
      row("Books and supplies", costCells(books, booksReason.map(r => [r])), "Books"),
      row("Room and board", roomCells, "Room & board"),
      row("Other expenses", costCells(other, otherReason.map(r => [r])), "Other"),
      row("Annual full cost", costCells(annual, selected.map(c => costReasons(c))), "Annual"),
      row("4-year full cost", costCells(four, selected.map(c => costReasons(c))), "4-year"),
    ]));

    const debtBest = bestIndexes(vals.map(v => v.debt), "min");
    const debtLabel = "Median debt";
    details.append(section("Debt", [
      row(debtLabel, selected.map((c, i) => moneyCell(vals[i]!.debt, [vals[i]!.debtReason], debtBest.has(i)))),
    ]));

    details.append(section("Payback · " + residencyLabel, [
      row("Payback (years)", paybackCells, "Years"),
    ]));

    details.append(section("College", [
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

    if (selected.length) board.append(details);

    // Cards and detail rows share one horizontal scroller on mobile, so their columns always stay aligned.
    const strip = node("div", "compare-strip");
    const track = node("div", "compare-track");
    track.append(...stripChildren());
    strip.append(track);
    if (cols > 1) {
      const hint = node("p", "compare-swipe", "Swipe sideways to see all three slots →");
      board.append(hint);
      strip.setAttribute("role", "region");
      strip.setAttribute("aria-label", "College comparison cards and details");
      strip.tabIndex = 0;
    }
    board.append(strip);
    strip.scrollLeft = previousScroll;
    if (focused >= 0) {
      restoringFocus = true;
      pickers[focused]!.input.focus({ preventScroll: true });
      restoringFocus = false;
    }

    function stripChildren(): Element[] {
      return [...board.children];
    }
  }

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
