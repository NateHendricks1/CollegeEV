import type { College } from "../lib/college.ts";
import { enhanceMajorSelect, type MajorSelect } from "./major-select.ts";
import { readMajorParam } from "../lib/major-ids.ts";

type Residency = "in" | "out";
type Sort = "payback" | "earnings" | "cost" | "debt";
type Direction = "asc" | "desc";
type Kind = "all" | "public" | "private";
interface View {
  res: Residency;
  sort: Sort;
  dir: Direction;
  type: Kind;
  state: string;
  q: string;
  major: string;
}

type Reason = "suppressed" | "not-reported";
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

const source = document.getElementById("college-data");
const table = document.getElementById("college-list") as HTMLTableElement | null;

if (source && table) {
  const colleges = JSON.parse(source.textContent || "[]") as College[];
  const body = table.tBodies[0]!;
  const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const controls = el<HTMLDivElement>("list-controls");
  const search = el<HTMLInputElement>("college-search");
  const type = el<HTMLSelectElement>("college-type");
  const state = el<HTMLSelectElement>("college-state");
  const majorSelect = el<HTMLSelectElement>("college-major");
  const filterToggle = el<HTMLButtonElement>("filter-toggle");
  const filterPanel = el<HTMLDivElement>("filter-panel");
  const filterLabel = el<HTMLSpanElement>("filter-toggle-label");
  const compact = window.matchMedia("(max-width: 639px)");

  let majorPicker: MajorSelect | null = null;

  function setFilterPanel(open: boolean) {
    if (!open) majorPicker?.close();
    filterToggle.setAttribute("aria-expanded", String(open));
    filterPanel.dataset.open = String(open);
  }
  filterToggle.addEventListener("click", () => {
    setFilterPanel(filterToggle.getAttribute("aria-expanded") !== "true");
  });
  controls.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && compact.matches && filterToggle.getAttribute("aria-expanded") === "true") {
      setFilterPanel(false);
      filterToggle.focus();
    }
  });
  compact.addEventListener("change", () => {
    const active = document.activeElement;
    if (compact.matches && filterPanel.dataset.open !== "true" && filterPanel.contains(active)) {
      filterToggle.focus();
    } else if (!compact.matches && active === filterToggle) {
      type.focus();
    }
  });

  const mobileSort = el<HTMLSelectElement>("college-sort");
  const count = el<HTMLParagraphElement>("result-count");
  const reset = el<HTMLButtonElement>("reset-filters");
  const empty = el<HTMLDivElement>("empty-results");
  const emptyReset = el<HTMLButtonElement>("empty-clear");
  const residencyButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-residency]")];
  const sortButtons = [...table.querySelectorAll<HTMLButtonElement>("[data-sort]")];
  const mobileLabel = document.querySelector<HTMLElement>(".mobile-table-label")!;
  const mobileSortRow = el<HTMLDivElement>("mobile-sort-row");
  const mobileSortButtons = [...mobileSortRow.querySelectorAll<HTMLButtonElement>("[data-mobile-sort]")];
  const rows = new Map([...body.rows].map(row => [Number(row.dataset.id), row]));
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  const defaultDir = (sort: Sort): Direction => sort === "earnings" ? "desc" : "asc";
  const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("en-US");
  const money = (n: number) => "$" + n.toLocaleString("en-US");
  const validStates = new Set(colleges.map(c => c.state));

  function readURL(): View {
    const p = new URLSearchParams(window.location.search);
    const sortParam = p.get("sort");
    const sort: Sort = sortParam === "earnings" || sortParam === "cost" || sortParam === "debt" ? sortParam : "payback";
    const dirParam = p.get("dir");
    const typeParam = p.get("type");
    const st = (p.get("state") || "").toUpperCase();
    return {
      res: p.get("res") === "in" ? "in" : "out",
      sort,
      dir: dirParam === "asc" || dirParam === "desc" ? dirParam : defaultDir(sort),
      type: typeParam === "public" || typeParam === "private" ? typeParam : "all",
      state: validStates.has(st) ? st : "",
      q: p.get("q") || "",
      major: readMajorParam(p),
    };
  }

  let view = readURL();

  function writeURL() {
    const p = new URLSearchParams();
    if (view.res === "in") p.set("res", "in");
    if (view.sort !== "payback") p.set("sort", view.sort);
    if (view.sort !== "payback" || view.dir !== "asc") p.set("dir", view.dir);
    if (view.type !== "all") p.set("type", view.type);
    if (view.state) p.set("state", view.state);
    if (view.q) p.set("q", view.q);
    if (view.major) p.set("major", view.major);
    const query = p.toString();
    window.history.replaceState(null, "", window.location.pathname + (query ? "?" + query : "") + window.location.hash);
  }

  let majorData: MajorData | null = null;
  let majorPromise: Promise<void> | null = null;
  const collator = new Intl.Collator("en-US", { sensitivity: "base" });

  function loadMajors(): Promise<void> {
    if (!majorPromise) {
      majorPromise = fetch("/data/majors.json")
        .then(r => { if (!r.ok) throw new Error("majors " + r.status); return r.json(); })
        .then((d: MajorData) => { majorData = d; })
        .catch(() => { majorData = null; });
    }
    return majorPromise;
  }

  function currentMajor() {
    if (!view.major || !majorData) return null;
    return majorData.majors.find(m => m.id === view.major) ?? null;
  }

  // Metrics for the current major and residency. Without a major these are the institution-level values.
  let metrics = new Map<number, Metrics>();
  function computeMetrics() {
    const major = currentMajor();
    const out = view.res === "out";
    metrics = new Map();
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
  }
  computeMetrics();

  function selected(c: College): Metrics {
    return metrics.get(c.id)!;
  }

  function node(tag: string, className: string, text?: string): HTMLElement {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function missing(reasons: (string | undefined)[]): HTMLElement {
    const label = reasons.includes("suppressed") ? "Suppressed for privacy" : "Not reported";
    const n = node("span", "missing-value");
    n.title = label;
    const dash = node("span", "num", "—");
    dash.setAttribute("aria-hidden", "true");
    n.append(dash, " ", node("span", "", label));
    return n;
  }

  function updateResidencyRows() {
    computeMetrics();
    const major = currentMajor();
    const values = colleges.map(c => selected(c).payback).filter((v): v is number => v !== null).sort((a, b) => a - b);
    const max = values.length ? values[values.length - 1]! : 0;
    const threshold = values.length ? values[Math.ceil(values.length * 0.75)]! : Infinity;
    const out = view.res === "out";
    const label = out ? "Out-of-state" : "In-state";

    for (const c of colleges) {
      const row = rows.get(c.id)!;
      const v = selected(c);
      const rank = row.cells[0]!;
      const cost = row.querySelector<HTMLElement>(".cell-cost")!;
      const payback = row.querySelector<HTMLElement>(".cell-payback")!;
      const earningsCell = row.querySelector<HTMLElement>(".cell-earnings")!;
      earningsCell.replaceChildren(
        node("span", "mobile-detail", "Earnings "),
        v.earnings === null ? missing([v.earningsReason ?? undefined]) : node("span", "num", money(v.earnings)),
      );

      if (v.rank !== null) rank.textContent = String(v.rank);
      else {
        const dash = node("span", "", "—");
        dash.setAttribute("aria-hidden", "true");
        rank.replaceChildren(dash, node("span", "sr-only", "Unranked"));
      }

      const debtCell = row.querySelector<HTMLElement>(".cell-debt")!;
      debtCell.replaceChildren(
        node("span", "mobile-detail", v.debt === null ? "Debt: " : "Debt "),
        v.debt === null ? missing([v.debtReason ?? undefined]) : node("span", "num", money(v.debt)),
      );

      const living = c.livingArrangement === "off-campus"
        ? ["ROOMBOARD_OFF", "OTHEREXPENSE_OFF"]
        : c.livingArrangement === null
          ? ["ROOMBOARD_ON", "OTHEREXPENSE_ON", "ROOMBOARD_OFF", "OTHEREXPENSE_OFF"]
          : ["ROOMBOARD_ON", "OTHEREXPENSE_ON"];
      const costReasons = [out ? "TUITIONFEE_OUT" : "TUITIONFEE_IN", "BOOKSUPPLY", ...living].map(f => c.missing[f]);
      cost.replaceChildren(
        node("span", "mobile-detail", "Cost "),
        v.cost === null ? missing(costReasons) : node("span", "num", money(v.cost)),
      );

      if (v.payback === null) {
        const wrap = node("span", "payback is-missing");
        wrap.append(missing([v.earningsReason ?? undefined, ...costReasons]));
        payback.replaceChildren(wrap);
      } else {
        const long = v.payback >= threshold;
        const wrap = node("span", long ? "payback is-long" : "payback");
        const track = node("span", "payback-track");
        track.setAttribute("aria-hidden", "true");
        const bar = node("span", "payback-bar");
        bar.style.width = (max > 0 ? Math.max(0, v.payback / max * 100) : 0).toFixed(2) + "%";
        track.append(bar);
        const value = node("span", "payback-value num", v.payback.toFixed(1));
        value.append(node("span", "sr-only", " years"));
        wrap.append(track, value);
        if (long) {
          wrap.title = "Among the longest quarter of payback periods";
          wrap.append(node("span", "sr-only", ", among the longest quarter"));
        }
        payback.replaceChildren(wrap);
      }
    }

    const best = colleges.filter(c => selected(c).payback !== null)
      .sort((a, b) => selected(a).rank! - selected(b).rank!)[0];
    const heroNumber = document.querySelector<HTMLElement>(".hero-number")!;
    document.querySelector<HTMLElement>(".hero-label")!.textContent = "Shortest payback · " + label + (major ? " · " + major.name : "");
    heroNumber.textContent = best ? selected(best).payback!.toFixed(1) : "—";
    const detail = document.querySelector<HTMLElement>(".hero-detail");
    if (detail) {
      detail.hidden = !best;
      if (best) {
        detail.querySelector(".hero-college")!.textContent = best.displayName;
        const meta = detail.querySelector(".hero-meta")!;
        meta.replaceChildren(label + " · ", node("span", "num", money(selected(best).cost!)), " per year");
      }
    }
    el("cost-heading-label").textContent = out ? "Annual out-of-state cost" : "Annual in-state cost";
    table!.querySelector("caption")!.textContent =
      "Colleges showing " + label.toLowerCase() + " costs. Rank is the payback rank for " + label.toLowerCase() +
      ". Payback is four years of full cost of attendance divided by median graduate earnings." +
      (major ? " Earnings are for " + major.name + " graduates." : "");
    el("earnings-heading-label").textContent = major ? major.name + " earnings" : "Median earnings";
    el("debt-heading-label").textContent = major ? (major.kind === "area" ? "Area debt" : "Program debt") : "Median debt";
    el("debt-scope").textContent = major
      ? (major.kind === "area"
        ? "Area debt is the borrower-weighted average of program median debts in " + major.name + "."
        : "Program debt is the median debt of " + major.name + " graduates.")
      : "Median debt is the college-wide median for graduates.";
    const majorLabel = document.getElementById("list-major-label")!;
    majorLabel.textContent = major ? " · " + major.name : "";
  }

  function syncControls() {
    const activeFilters = Number(view.type !== "all") + Number(view.state !== "") + Number(view.major !== "");
    if (majorSelect.value !== view.major) majorSelect.value = view.major;
    majorPicker?.sync();
    if (activeFilters > 0) {
      const badge = document.createElement("span");
      badge.className = "num";
      badge.textContent = String(activeFilters);
      const description = document.createElement("span");
      description.className = "sr-only";
      description.textContent = activeFilters === 1 ? " active filter" : " active filters";
      filterLabel.replaceChildren("Filter & sort · ", badge, description);
    } else {
      filterLabel.textContent = "Filter & sort";
    }
    if (search.value !== view.q) search.value = view.q;
    type.value = view.type;
    state.value = view.state;
    mobileSort.value = view.sort + ":" + view.dir;
    for (const b of residencyButtons) b.setAttribute("aria-pressed", String(b.dataset.residency === view.res));
    for (const b of sortButtons) {
      const active = b.dataset.sort === view.sort;
      const th = b.closest("th")!;
      if (active) th.setAttribute("aria-sort", view.dir === "asc" ? "ascending" : "descending");
      else th.removeAttribute("aria-sort");
      b.querySelector(".sort-arrow")!.textContent = active ? (view.dir === "asc" ? "↑" : "↓") : "";
    }
    for (const b of mobileSortButtons) {
      const sort = b.dataset.mobileSort as Sort;
      const active = sort === view.sort;
      const dir = active ? view.dir : defaultDir(sort);
      b.setAttribute("aria-pressed", String(active));
      b.querySelector(".sort-arrow")!.textContent = active ? (dir === "asc" ? "↑" : "↓") : "";
      const name = sort === "payback" ? "Payback in years" : sort === "earnings" ? "Earnings" : "Cost";
      const direction = sort === "payback"
        ? (dir === "asc" ? "shortest first" : "longest first")
        : (dir === "asc" ? "lowest first" : "highest first");
      b.setAttribute("aria-label", (active ? name + ", " : "Sort by " + name.toLowerCase() + ", ") + direction);
    }
  }

  function render(options: { data?: boolean; animate?: boolean } = {}) {
    const animate = !!options.animate && !reduced.matches;
    const before = new Map<HTMLElement, number>();
    if (animate) {
      for (const row of Array.from(body.rows)) {
        row.getAnimations().forEach(a => a.cancel());
        if (!row.hidden) {
          const y = row.getBoundingClientRect().top;
          if (y > -150 && y < window.innerHeight + 150) before.set(row, y);
        }
      }
    }

    if (options.data) {
      // The initial out-of-state markup already contains the correct values.
      updateResidencyRows();
    }

    const terms = normalize(view.q).trim().split(/\s+/).filter(Boolean);
    const sorted = [...colleges].sort((a, b) => {
      const metric = (c: College): number | null => {
        const v = selected(c);
        return view.sort === "earnings" ? v.earnings : view.sort === "cost" ? v.cost : view.sort === "debt" ? v.debt : v.payback;
      };
      const av = metric(a), bv = metric(b);
      if (av === null && bv !== null) return 1;
      if (bv === null && av !== null) return -1;
      if (av !== null && bv !== null && av !== bv) return view.dir === "asc" ? av - bv : bv - av;
      return (selected(a).rank ?? Infinity) - (selected(b).rank ?? Infinity) || a.id - b.id;
    });

    let shown = 0;
    for (const c of sorted) {
      const row = rows.get(c.id)!;
      const text = normalize(c.displayName + " " + c.name);
      const matchType = view.type === "all" ||
        (view.type === "public" ? c.control === 1 : c.control === 2 || c.control === 3);
      const matches = matchType && (!view.state || c.state === view.state) && terms.every(t => text.includes(t));
      row.hidden = !matches;
      if (matches) shown++;
      body.appendChild(row);
    }

    if (currentMajor()) {
      const withData = sorted.filter(c => {
        const row = rows.get(c.id)!;
        return !row.hidden && selected(c).earnings !== null;
      }).length;
      count.replaceChildren("Showing ", node("span", "num", String(withData)), " with data");
    } else {
      count.replaceChildren(
        "Showing ", node("span", "num", String(shown)), " of ", node("span", "num", String(colleges.length)),
      );
    }
    empty.hidden = shown !== 0;
    table!.hidden = shown === 0;
    // With JavaScript, the interactive sort row replaces the static mobile label.
    mobileLabel.hidden = true;
    mobileSortRow.hidden = shown === 0;
    reset.hidden = shown === 0 || !(view.type !== "all" || view.state || view.q || view.major);

    const titles: Record<Sort, string> = { payback: "payback", earnings: "earnings", cost: "cost", debt: "debt" };
    document.getElementById("list-sort-label")!.textContent = titles[view.sort];

    if (animate) {
      for (const row of Array.from(body.rows)) {
        if (row.hidden) continue;
        const first = before.get(row);
        if (first === undefined) continue;
        const last = row.getBoundingClientRect().top;
        const delta = first - last;
        if (Math.abs(delta) > 1 && last > -150 && last < window.innerHeight + 150) {
          row.animate([{ transform: "translateY(" + delta + "px)" }, { transform: "translateY(0)" }], {
            duration: 150,
            easing: "ease-out",
          });
        }
      }
    }
    syncControls();
  }

  function change(next: Partial<View>) {
    const residencyChanged = next.res !== undefined && next.res !== view.res;
    const majorChanged = next.major !== undefined && next.major !== view.major;
    const sortingChanged = next.sort !== undefined || next.dir !== undefined;
    view = { ...view, ...next };
    writeURL();
    if (view.major && !majorData) {
      const requested = view.major;
      loadMajors().then(() => {
        if (view.major !== requested) return;
        if (!currentMajor()) { view = { ...view, major: "" }; writeURL(); }
        render({ data: true });
      });
      return;
    }
    const dataChanged = residencyChanged || majorChanged;
    render({ data: dataChanged, animate: dataChanged || sortingChanged });
  }

  for (const b of residencyButtons) {
    b.addEventListener("click", () => change({ res: b.dataset.residency === "out" ? "out" : "in" }));
  }
  for (const b of sortButtons) {
    b.addEventListener("click", () => {
      const sort = b.dataset.sort as Sort;
      const dir = view.sort === sort ? (view.dir === "asc" ? "desc" : "asc") : defaultDir(sort);
      change({ sort, dir });
    });
  }
  for (const b of mobileSortButtons) {
    b.addEventListener("click", () => {
      const sort = b.dataset.mobileSort as Sort;
      const dir = view.sort === sort ? (view.dir === "asc" ? "desc" : "asc") : defaultDir(sort);
      change({ sort, dir });
    });
  }
  mobileSort.addEventListener("change", () => {
    const [sort, dir] = mobileSort.value.split(":") as [Sort, Direction];
    change({ sort, dir });
  });
  search.addEventListener("input", () => change({ q: search.value }));
  type.addEventListener("change", () => change({ type: type.value as Kind }));
  state.addEventListener("change", () => change({ state: state.value }));
  majorSelect.addEventListener("change", () => change({ major: majorSelect.value }));
  majorSelect.addEventListener("focus", () => { loadMajors(); }, { once: true });
  majorPicker = enhanceMajorSelect(majorSelect, loadMajors);

  function clearFilters(focusSearch: boolean) {
    change({ type: "all", state: "", q: "", major: "" });
    if (focusSearch) search.focus();
  }
  reset.addEventListener("click", () => clearFilters(true));
  emptyReset.addEventListener("click", () => clearFilters(true));

  window.addEventListener("popstate", () => {
    view = readURL();
    if (view.major && !majorData) {
      loadMajors().then(() => {
        if (!currentMajor()) view = { ...view, major: "" };
        render({ data: true });
      });
      return;
    }
    render({ data: true });
  });

  // Reveal enhanced controls only after this script has initialized.
  controls.hidden = false;
  document.querySelectorAll<HTMLElement>("[data-enhanced]").forEach(n => { n.hidden = false; });
  document.querySelectorAll<HTMLElement>("[data-static]").forEach(n => { n.hidden = true; });

  const initial = readURL();
  if (initial.major) {
    loadMajors().then(() => {
      if (!currentMajor()) { view = { ...view, major: "" }; }
      render({ data: true });
      writeURL();
    });
  } else {
    render({ data: initial.res === "in" });
    writeURL();
  }
}
