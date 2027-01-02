import { withBase } from "../lib/base.ts";
import type { College } from "../lib/college.ts";
import { earningsRanks } from "../lib/ranking.ts";
import { enhanceMajorSelect } from "./major-select.ts";
import { readMajorParam } from "../lib/major-ids.ts";

type Residency = "in" | "out";
type Sort = "payback" | "earnings" | "cost" | "debt";
type Direction = "asc" | "desc";
interface View {
  res: Residency;
  sort: Sort;
  dir: Direction;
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
  const majorSelect = el<HTMLSelectElement>("college-major");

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

  function readURL(): View {
    const p = new URLSearchParams(window.location.search);
    // The state and college type filters were removed; drop their parameters from older links.
    if (p.has("state") || p.has("type")) {
      p.delete("state");
      p.delete("type");
      const query = p.toString();
      window.history.replaceState(window.history.state, "", window.location.pathname + (query ? "?" + query : "") + window.location.hash);
    }
    const sortParam = p.get("sort");
    const dirParam = p.get("dir");
    const explicit: Sort | null =
      sortParam === "earnings" || sortParam === "cost" || sortParam === "debt" || sortParam === "payback" ? sortParam : null;
    // Older links to the reverse payback sort stored only dir=desc.
    const sort: Sort = explicit ?? (dirParam === "asc" || dirParam === "desc" ? "payback" : "earnings");
    return {
      res: p.get("res") === "in" ? "in" : "out",
      sort,
      dir: dirParam === "asc" || dirParam === "desc" ? dirParam : defaultDir(sort),
      q: p.get("q") || "",
      major: readMajorParam(p),
    };
  }

  let view = readURL();

  function writeURL() {
    const p = new URLSearchParams();
    if (view.res === "in") p.set("res", "in");
    if (view.sort !== "earnings" || view.dir !== defaultDir(view.sort)) {
      p.set("sort", view.sort);
      p.set("dir", view.dir);
    }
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
      majorPromise = fetch(withBase("/data/majors.json"))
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
    const max = Math.max(0, ...colleges.map(c => selected(c).earnings ?? 0));
    const out = view.res === "out";
    const label = out ? "Out-of-state" : "In-state";

    for (const c of colleges) {
      const row = rows.get(c.id)!;
      const v = selected(c);
      const cost = row.querySelector<HTMLElement>(".cell-cost")!;
      const payback = row.querySelector<HTMLElement>(".cell-payback")!;
      const earningsCell = row.querySelector<HTMLElement>(".cell-earnings")!;
      earningsCell.replaceChildren();
      if (v.earnings !== null) {
        const wrap = node("span", "earnings");
        const track = node("span", "earnings-track");
        track.setAttribute("aria-hidden", "true");
        const bar = node("span", "earnings-bar");
        bar.style.width = (max > 0 ? Math.max(0, v.earnings / max * 100) : 0).toFixed(2) + "%";
        track.append(bar);
        wrap.append(track, node("span", "earnings-value num", money(v.earnings)));
        earningsCell.append(wrap);
      } else {
        const wrap = node("span", "earnings is-missing");
        wrap.append(missing([v.earningsReason ?? undefined]));
        earningsCell.append(wrap);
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

      payback.replaceChildren(node("span", "mobile-detail", v.payback === null ? "Payback: " : "Payback "));
      if (v.payback === null) {
        payback.append(missing([v.earningsReason ?? undefined, ...costReasons]));
      } else {
        const value = node("span", "num", v.payback.toFixed(1));
        value.append(node("span", "sr-only", " years"));
        const unit = node("span", "mobile-unit", " yr");
        unit.setAttribute("aria-hidden", "true");
        payback.append(value, unit);
      }
    }

    el("cost-heading-label").textContent = out ? "Annual out-of-state cost" : "Annual in-state cost";
    table!.querySelector("caption")!.textContent =
      "Colleges showing " + label.toLowerCase() + " costs. Colleges are ranked by median earnings by default; rank numbers reflect the current sort." +
      " Payback is four years of full cost of attendance divided by median graduate earnings." +
      (major ? " Earnings are for " + major.name + " graduates." : "");
    el("earnings-heading-label").textContent = major ? major.name + " earnings" : "Median earnings";
  }

  let explainers: { update(): void } | undefined;

  function syncControls() {
    explainers?.update();
    if (majorSelect.value !== view.major) majorSelect.value = view.major;
    majorPicker?.sync();
    if (search.value !== view.q) search.value = view.q;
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
      const name = sort === "payback" ? "Payback in years" : sort === "earnings" ? "Earnings" : sort === "debt" ? "Debt" : "Cost";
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
    sorted.forEach((c, i) => {
      const row = rows.get(c.id)!;
      const rank = row.querySelector<HTMLElement>(".cell-rank")!;
      if (selected(c)[view.sort] !== null) {
        rank.textContent = String(i + 1);
      } else {
        const dash = node("span", "", "—");
        dash.setAttribute("aria-hidden", "true");
        rank.replaceChildren(dash, node("span", "sr-only", "Unranked"));
      }
      const text = normalize(c.displayName + " " + c.name);
      const matches = terms.every(t => text.includes(t));
      row.hidden = !matches;
      if (matches) shown++;
      body.appendChild(row);
    });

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
    const note = el<HTMLSpanElement>("ranking-note");
    const asc = view.dir === "asc";
    let ranking: string;
    if (view.sort === "earnings") {
      ranking = "Ranked by median earnings" + " 4 years after graduation" + (asc ? ", lowest first." : ".");
    } else if (view.sort === "cost") {
      ranking = "Ranked by annual " + (view.res === "in" ? "in-state" : "out-of-state") + " cost, " + (asc ? "lowest first." : "highest first.");
    } else if (view.sort === "debt") {
      ranking = "Ranked by median debt, " + (asc ? "lowest first." : "highest first.");
    } else {
      ranking = "Ranked by payback, " + (asc ? "shortest first." : "longest first.");
    }
    if (note.textContent !== ranking) {
      note.replaceChildren(...ranking.split(/(\$?\d+(?:[,.-]\d+)*)/g).filter(Boolean).map(part =>
        /^\$?\d+(?:[,.-]\d+)*$/.test(part) ? node("span", "num", part) : document.createTextNode(part)));
    }

    const alternate = view.sort !== "earnings";
    if (alternate) table!.dataset.mobileHead = view.sort;
    else delete table!.dataset.mobileHead;
    const visible = alternate ? colleges.filter(c => !rows.get(c.id)!.hidden) : [];
    const mobileMax = alternate
      ? Math.max(0, ...visible.map(c => selected(c)[view.sort] ?? 0))
      : 0;
    for (const c of colleges) {
      const row = rows.get(c.id)!;
      let track = row.querySelector<HTMLElement>(".mobile-sort-track");
      if (!alternate) {
        track?.remove();
        continue;
      }
      if (!track) {
        track = node("span", "mobile-sort-track");
        track.setAttribute("aria-hidden", "true");
        track.append(node("span", "mobile-sort-bar"));
        row.querySelector(".cell-college")!.append(track);
      }
      const value = selected(c)[view.sort];
      track.style.visibility = value === null ? "hidden" : "";
      const bar = track.firstElementChild as HTMLElement;
      bar.style.width = (value !== null && mobileMax > 0 ? Math.max(0, value / mobileMax * 100) : 0).toFixed(2) + "%";
    }

    empty.hidden = shown !== 0;
    table!.hidden = shown === 0;
    // With JavaScript, the interactive sort row replaces the static mobile label.
    mobileLabel.hidden = true;
    mobileSortRow.hidden = shown === 0;
    reset.hidden = shown === 0 || !(view.q || view.major || view.res !== "out" || view.sort !== "earnings" || view.dir !== "desc");

    const major = currentMajor();
    const reverse = view.dir !== defaultDir(view.sort)
      ? " (" + (view.dir === "asc" ? "lowest first" : "highest first") + ")"
      : "";
    count.append((major ? " · " + major.name : "") + " · by " + view.sort + reverse);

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
  search.addEventListener("input", () => change({ q: search.value }));
  majorSelect.addEventListener("change", () => change({ major: majorSelect.value }));
  majorSelect.addEventListener("focus", () => { loadMajors(); }, { once: true });
  const majorPicker = enhanceMajorSelect(majorSelect, loadMajors);

  function clearFilters(focusSearch: boolean) {
    change({ q: "", major: "", res: "out", sort: "earnings", dir: "desc" });
    if (window.location.search || window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname);
    }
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
  document.querySelector<HTMLElement>(".mobile-table-label")!.hidden = true;
  document.documentElement.classList.remove("list-pending");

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
  // Load explainers after the initial list is interactive.
  requestAnimationFrame(() => {
    setTimeout(() => {
      import("./column-explainers.ts").then(({ createColumnExplainers }) => {
        explainers = createColumnExplainers(table, () => ({ res: view.res, major: currentMajor() }));
      }).catch(() => {
        // The note below the list remains available if the module cannot load.
      });
    }, 0);
  });
}
