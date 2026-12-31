import type { College } from "../lib/college.ts";

type Residency = "in" | "out";
type Sort = "payback" | "earnings" | "cost";
type Direction = "asc" | "desc";
type Kind = "all" | "public" | "private";
interface View {
  res: Residency;
  sort: Sort;
  dir: Direction;
  type: Kind;
  state: string;
  q: string;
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
  const filterToggle = el<HTMLButtonElement>("filter-toggle");
  const filterPanel = el<HTMLDivElement>("filter-panel");
  const filterLabel = el<HTMLSpanElement>("filter-toggle-label");
  const compact = window.matchMedia("(max-width: 639px)");

  function setFilterPanel(open: boolean) {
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
    const sort: Sort = sortParam === "earnings" || sortParam === "cost" ? sortParam : "payback";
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
    const query = p.toString();
    window.history.replaceState(null, "", window.location.pathname + (query ? "?" + query : "") + window.location.hash);
  }

  function selected(c: College) {
    return view.res === "out"
      ? { rank: c.rank, cost: c.costOutOfState, payback: c.paybackOutOfState }
      : { rank: c.inStateRank, cost: c.costInState, payback: c.paybackInState };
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

      if (v.rank !== null) rank.textContent = String(v.rank);
      else {
        const dash = node("span", "", "—");
        dash.setAttribute("aria-hidden", "true");
        rank.replaceChildren(dash, node("span", "sr-only", "Unranked"));
      }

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
        wrap.append(missing([c.missing.MD_EARN_WNE_4YR, ...costReasons]));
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
    document.querySelector<HTMLElement>(".hero-label")!.textContent = "Shortest payback · " + label;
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
      ". Payback is four years of full cost of attendance divided by median graduate earnings.";
  }

  function syncControls() {
    const activeFilters = Number(view.type !== "all") + Number(view.state !== "");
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
        return view.sort === "earnings" ? c.earnings4yr : view.sort === "cost" ? v.cost : v.payback;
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

    count.replaceChildren(
      "Showing ", node("span", "num", String(shown)), " of ", node("span", "num", String(colleges.length)),
    );
    empty.hidden = shown !== 0;
    table!.hidden = shown === 0;
    // With JavaScript, the interactive sort row replaces the static mobile label.
    mobileLabel.hidden = true;
    mobileSortRow.hidden = shown === 0;
    reset.hidden = shown === 0 || !(view.type !== "all" || view.state || view.q);

    const titles: Record<Sort, string> = { payback: "payback", earnings: "earnings", cost: "cost" };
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
    const sortingChanged = next.sort !== undefined || next.dir !== undefined;
    view = { ...view, ...next };
    writeURL();
    render({ data: residencyChanged, animate: residencyChanged || sortingChanged });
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

  function clearFilters(focusSearch: boolean) {
    change({ type: "all", state: "", q: "" });
    if (focusSearch) search.focus();
  }
  reset.addEventListener("click", () => clearFilters(true));
  emptyReset.addEventListener("click", () => clearFilters(true));

  window.addEventListener("popstate", () => {
    view = readURL();
    render({ data: true });
  });

  // Reveal enhanced controls only after this script has initialized.
  controls.hidden = false;
  document.querySelectorAll<HTMLElement>("[data-enhanced]").forEach(n => { n.hidden = false; });
  document.querySelectorAll<HTMLElement>("[data-static]").forEach(n => { n.hidden = true; });

  const initial = readURL();
  render({ data: initial.res === "in" });
  writeURL();
}
