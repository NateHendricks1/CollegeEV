type Metric = "earnings" | "cost" | "debt" | "payback";
interface Context {
  res: "in" | "out";
  major: { name: string; kind: "major" | "area" } | null;
}

export function createColumnExplainers(table: HTMLTableElement, getContext: () => Context) {
  const headings = [...table.querySelectorAll<HTMLButtonElement>("thead button[data-sort]")];
  const summary = document.querySelector<HTMLElement>("#list-controls .control-summary");
  const mobileRow = document.getElementById("mobile-sort-row");
  const mobile = window.matchMedia("(max-width: 720px)");

  const pop = document.createElement("div");
  pop.id = "column-explainer";
  pop.className = "column-explainer";
  pop.hidden = true;
  document.body.append(pop);

  type Active = { key: Metric | "all"; anchor: HTMLElement; trigger: HTMLElement; tapped: boolean };
  let active: Active | null = null;
  let openTimer = 0;
  let closeTimer = 0;
  let suppressed: HTMLElement | null = null;

  const clearTimers = () => {
    window.clearTimeout(openTimer);
    window.clearTimeout(closeTimer);
  };

  function text(value: string): Node[] {
    return value.split(/(\$?\d+(?:[–-]\d+)*)/g).map((part, i) => {
      if (i % 2 === 0) return document.createTextNode(part);
      const n = document.createElement("span");
      n.className = "num";
      n.textContent = part;
      return n;
    });
  }

  function content(key: Metric): { title: string; body: string } {
    const { res, major } = getContext();
    const residency = res === "in" ? "in-state" : "out-of-state";
    switch (key) {
      case "earnings":
        return {
          title: major ? major.name + " earnings" : "Median earnings",
          body: major
            ? "Earnings four years after finishing, in 2024 dollars, for federally aided graduates who were working and not enrolled. " +
              (major.kind === "area"
                ? "Showing " + major.name + ": the average of its program medians, weighted by the number of graduates in each program."
                : "Showing the median for " + major.name + " graduates.")
            : "Median earnings four years after finishing for federally aided graduates from 2017–18 and 2018–19 who were working and not enrolled. Amounts are in 2024 dollars. Selecting a major switches this to that major's earnings.",
        };
      case "cost":
        return {
          title: "Annual " + residency + " cost",
          body: "The full cost of attendance for one year in 2025–26, before financial aid. It includes tuition and fees, books and supplies, room and board, and other living expenses. " +
            "Showing " + residency + " costs; the toggle switches between in-state and out-of-state.",
        };
      case "debt":
        return {
          title: major ? (major.kind === "area" ? "Area debt" : "Program debt") : "Median debt",
          body: (major
              ? (major.kind === "area"
                ? "The average of program median federal student loan debts in " + major.name + ", weighted by the number of borrowers."
                : "The median federal student loan debt of " + major.name + " graduates who borrowed, measured at completion.")
              : "The median federal student loan debt of graduates who borrowed, measured when they finished or left college.") +
            " It excludes private loans, Parent PLUS loans, and Perkins loans. Debt is context only and is not part of payback or rank.",
        };
      case "payback":
        return {
          title: "Payback (years)",
          body: "Payback = 4 × annual full cost ÷ median earnings. A shorter payback is better. " +
            "It uses " + residency + " costs before financial aid and " +
            (major ? major.name + " " : "") + "earnings before taxes.",
        };
    }
  }

  let selectedMetric: Metric = "payback";

  function renderContent(key: Metric | "all") {
    const focused = pop.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.explainerChoice : undefined;
    pop.replaceChildren();
    if (key === "all") {
      const choices = document.createElement("div");
      choices.className = "column-explainer-choices";
      choices.setAttribute("role", "group");
      choices.setAttribute("aria-label", "Choose an explanation");
      for (const [k, label] of [["payback", "Payback"], ["earnings", "Earnings"], ["cost", "Cost"], ["debt", "Debt"]] as const) {
        const choice = document.createElement("button");
        choice.type = "button";
        choice.textContent = label;
        choice.dataset.explainerChoice = k;
        choice.setAttribute("aria-pressed", String(k === selectedMetric));
        choice.addEventListener("click", () => {
          selectedMetric = k;
          renderContent("all");
          position();
        });
        choices.append(choice);
      }
      pop.append(choices);
    }
    const shown = key === "all" ? selectedMetric : key;
    for (const k of [shown]) {
      const c = content(k);
      const section = document.createElement("div");
      section.className = "column-explainer-section";
      const title = document.createElement("p");
      title.className = "column-explainer-title";
      title.textContent = c.title;
      const body = document.createElement("p");
      body.append(...text(c.body));
      section.append(title, body);
      pop.append(section);
    }
    if (shown === "payback") {
      const link = document.createElement("a");
      link.href = "/methodology/";
      link.className = "column-explainer-link";
      link.textContent = "Read the methodology →";
      pop.append(link);
    }
    if (focused) pop.querySelector<HTMLButtonElement>('[data-explainer-choice="' + focused + '"]')?.focus({ preventScroll: true });
  }

  function position() {
    if (!active) return;
    const margin = 8;
    const viewportWidth = document.documentElement.clientWidth;
    const vv = window.visualViewport;
    const topLimit = (vv?.offsetTop ?? 0) + margin;
    const bottomLimit = (vv ? vv.offsetTop + vv.height : window.innerHeight) - margin;
    const r = active.anchor.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight || active.anchor.getClientRects().length === 0) {
      close();
      return;
    }
    const width = Math.min(active.key === "all" ? 360 : 320, viewportWidth - margin * 2);
    pop.style.width = width + "px";
    pop.style.maxHeight = "";
    const height = pop.getBoundingClientRect().height;
    const below = bottomLimit - (r.bottom + 6);
    const above = r.top - 6 - topLimit;
    const placeBelow = height <= below || below >= above;
    const available = Math.max(1, Math.min(bottomLimit - topLimit, placeBelow ? below : above));
    pop.style.maxHeight = Math.floor(available) + "px";
    const actual = Math.min(height, available);
    const top = placeBelow ? r.bottom + 6 : r.top - 6 - actual;
    const label = active.trigger.getBoundingClientRect();
    const preferred = active.key === "all"
      ? viewportWidth - margin - width
      : label.right - width + 12;
    const left = Math.max(margin, Math.min(preferred, viewportWidth - margin - width));
    pop.style.top = Math.round(Math.max(topLimit, Math.min(top, bottomLimit - actual))) + "px";
    // Constrain the rendered height to the remaining viewport as well.
    const rendered = pop.getBoundingClientRect();
    if (rendered.bottom > bottomLimit) pop.style.maxHeight = Math.floor(bottomLimit - rendered.top) + "px";
    pop.style.left = Math.round(left) + "px";
  }

  function close() {
    clearTimers();
    if (active) {
      if (active.tapped) active.trigger.setAttribute("aria-expanded", "false");
      else {
        const original = active.trigger.dataset.explainerDescription;
        if (original) active.trigger.setAttribute("aria-describedby", original);
        else active.trigger.removeAttribute("aria-describedby");
      }
    }
    active = null;
    pop.hidden = true;
  }

  function open(next: Active) {
    close();
    active = next;
    pop.classList.toggle("is-combined", next.key === "all");
    if (next.tapped) {
      pop.setAttribute("role", "region");
      pop.setAttribute("aria-label", "Column explanations");
      next.trigger.setAttribute("aria-expanded", "true");
      next.trigger.setAttribute("aria-controls", pop.id);
    } else {
      pop.setAttribute("role", "tooltip");
      pop.removeAttribute("aria-label");
      next.trigger.setAttribute("aria-describedby", pop.id);
    }
    renderContent(next.key);
    pop.hidden = false;
    pop.scrollTop = 0;
    position();
  }

  const coarse = window.matchMedia("(max-width: 720px), (hover: none)");

  // One combined trigger covers debt as well as the three metrics in the mobile sort row.
  const info = document.createElement("button");
  const infoLabel = document.createElement("span");
  infoLabel.className = "column-info-label";
  info.type = "button";
  info.className = "column-info";
  info.setAttribute("aria-expanded", "false");
  info.setAttribute("aria-controls", pop.id);
  const glyph = document.createElement("span");
  glyph.className = "column-info-glyph";
  glyph.setAttribute("aria-hidden", "true");
  glyph.textContent = "i";
  infoLabel.textContent = "What do these mean?";
  info.setAttribute("aria-label", "What do these mean?");
  info.append(glyph, infoLabel);
  function placeInfo() {
    if (mobile.matches && mobileRow) {
      mobileRow.append(info);
    } else if (summary) {
      summary.insertBefore(info, document.getElementById("reset-filters"));
    }
  }
  placeInfo();

  for (const button of headings) {
    const key = button.dataset.sort as Metric;
    const th = button.closest("th")!;
    const original = button.getAttribute("aria-describedby");
    if (original) button.dataset.explainerDescription = original;
    // Replace the native tooltip, which would overlap the custom popover.
    button.removeAttribute("title");
    th.removeAttribute("title");

    th.addEventListener("pointerenter", event => {
      if (event.pointerType !== "mouse") return;
      clearTimers();
      if (suppressed === button) return;
      if (active?.trigger === button) return;
      openTimer = window.setTimeout(() => open({ key, anchor: th, trigger: button, tapped: false }), 300);
    });
    th.addEventListener("pointerleave", event => {
      if (event.pointerType !== "mouse") return;
      window.clearTimeout(openTimer);
      if (suppressed === button) suppressed = null;
      scheduleClose();
    });
    button.addEventListener("pointerdown", () => {
      pointerFocus = button;
    });
    button.addEventListener("focus", () => {
      if (pointerFocus === button) {
        pointerFocus = null;
        return;
      }
      if (returningFocus) return;
      suppressed = null;
      open({ key, anchor: th, trigger: button, tapped: false });
    });
  }

  let pointerFocus: HTMLElement | null = null;
  let returningFocus = false;
  document.addEventListener("pointerup", () => {
    window.setTimeout(() => { pointerFocus = null; }, 0);
  });

  function scheduleClose() {
    window.clearTimeout(closeTimer);
    closeTimer = window.setTimeout(() => {
      if (!active || active.tapped) return;
      if (active.anchor.matches(":hover") || pop.matches(":hover")) return;
      if (pop.contains(document.activeElement)) return;
      if (document.activeElement === active.trigger && active.trigger.matches(":focus-visible")) return;
      close();
    }, 180);
  }

  pop.addEventListener("pointerenter", () => window.clearTimeout(closeTimer));
  pop.addEventListener("pointerleave", event => {
    if (event.pointerType === "mouse") scheduleClose();
  });

  info.addEventListener("click", () => {
    if (active?.trigger === info) close();
    else {
      const sorted = table.querySelector<HTMLElement>('th[aria-sort] button[data-sort]')?.dataset.sort;
      selectedMetric = (sorted as Metric | undefined) ?? "payback";
      open({ key: "all", anchor: mobile.matches && mobileRow ? mobileRow : info, trigger: info, tapped: true });
    }
  });

  document.addEventListener("pointerdown", event => {
    const target = event.target as Node;
    if (active && !pop.contains(target) && !active.trigger.contains(target)) close();
  });

  document.addEventListener("keydown", event => {
    if (!active) return;
    if (event.key === "Escape") {
      const trigger = active.trigger;
      const inside = pop.contains(document.activeElement);
      suppressed = trigger;
      close();
      if (inside) {
        returningFocus = true;
        trigger.focus();
        returningFocus = false;
      }
      return;
    }
    // The popover is outside the table so it is never clipped by it.
    // Keep its controls in the logical keyboard order next to the trigger.
    if (event.key === "Tab") {
      const items = [...pop.querySelectorAll<HTMLElement>("button, a[href]")];
      if (!items.length) return;
      const trigger = active.trigger;
      const current = document.activeElement as HTMLElement;
      const index = items.indexOf(current);
      if (!event.shiftKey && current === trigger) {
        event.preventDefault();
        items[0]!.focus();
      } else if (index >= 0) {
        if (event.shiftKey && index === 0) {
          event.preventDefault();
          suppressed = trigger;
          returningFocus = true;
          trigger.focus({ preventScroll: true });
          returningFocus = false;
        } else if (!event.shiftKey && index === items.length - 1) {
          returningFocus = true;
          trigger.focus({ preventScroll: true });
          returningFocus = false;
          close();
        }
      }
    }
  });

  document.addEventListener("focusin", event => {
    if (!active) return;
    const target = event.target as Node;
    if (active.trigger.contains(target) || pop.contains(target)) return;
    close();
  });

  const track = (event: Event) => {
    if (event.target instanceof Node && pop.contains(event.target)) return;
    position();
  };
  window.addEventListener("scroll", track, { passive: true, capture: true });
  window.addEventListener("resize", () => position());
  window.visualViewport?.addEventListener("resize", () => position());
  coarse.addEventListener("change", close);
  mobile.addEventListener("change", () => {
    close();
    placeInfo();
  });

  return {
    update() {
      if (!active) return;
      renderContent(active.key);
      position();
    },
  };
}
