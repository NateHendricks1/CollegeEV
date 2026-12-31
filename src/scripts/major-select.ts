import { createCombobox, normalizeText, type ComboboxOption } from "./combobox.ts";

// Keyed by display name: some specific majors and broad areas share an id.
const aliases: Record<string, string[]> = {
  "Computer Science": ["cs", "comp sci", "compsci", "coding", "programming"],
  "Computer & Information Sciences": ["it", "information technology", "information systems"],
  "Computer Engineering": ["ce", "comp e", "cecs"],
  "Economics": ["econ", "economy"],
  "Biology": ["bio", "life sciences"],
  "Biological Sciences": ["bio", "biology", "life sciences"],
  "Political Science": ["poli sci", "polsci", "polisci", "poly sci", "politics"],
  "Mechanical Engineering": ["mech e", "mech", "me"],
  "Electrical Engineering": ["ee", "elec eng"],
  "Chemical Engineering": ["chem e", "cheme"],
  "Biomedical Engineering": ["bme", "bioengineering"],
  "Civil Engineering": ["civil"],
  "Business": ["biz", "mba"],
  "Business Administration": ["ba", "business", "biz", "management"],
  "Accounting": ["acct", "cpa"],
  "Psychology": ["psych"],
  "Mathematics": ["math", "maths"],
  "Mathematics & Statistics": ["math", "maths", "stats"],
  "Chemistry": ["chem"],
  "Physical Sciences": ["physics"],
  "English Language & Literature": ["english", "literature"],
  "Health Professions": ["health", "premed", "pre-med", "medicine"],
  "Visual & Performing Arts": ["art", "arts", "music"],
  "Fine & Studio Arts": ["art"],
  "Drama & Theatre Arts": ["theater", "acting"],
  "Communication & Journalism": ["comm", "media"],
  "Communication & Media Studies": ["comm", "media"],
  "Foreign Languages & Linguistics": ["languages"],
  "Romance Languages": ["spanish", "french", "italian"],
  "Homeland Security & Criminal Justice": ["cj", "criminology"],
  "Social Sciences": ["social science"],
  "Sociology": ["soc"],
  "Anthropology": ["anthro"],
  "Philosophy & Religious Studies": ["phil"],
  "Public Affairs & Social Services": ["social work", "public policy"],
  "Parks, Recreation & Fitness": ["kinesiology", "pe"],
};

const clean = (s: string) => normalizeText(s).replace(/[.,]/g, "").replace(/\s+/g, " ").trim();

function filterMajors(options: ComboboxOption[], query: string): ComboboxOption[] {
  const q = clean(query);
  if (!q) return options;
  const terms = q.split(" ");
  return options.filter(o => {
    const name = clean(o.label);
    if (!o.group) return name.includes(q);
    const base = o.group === "Broad areas" ? o.label.replace(/ \(all programs\)$/, "") : o.label;
    const names = (aliases[base] ?? []).map(clean);
    for (const alias of names) {
      if (alias === q) return true;
      // Short abbreviations must match exactly; longer aliases also match as the user types.
      if (q.length >= 3 && alias.startsWith(q)) return true;
    }
    if (o.group === "Broad areas" && clean("broad areas").startsWith(q) && q.length >= 3) return true;
    // Match names only, so a search for a short alias doesn't pick up unrelated groups.
    const searchable = o.group === "Broad areas" ? clean(base) : name;
    const words = searchable.split(/[^a-z0-9]+/);
    // One- and two-letter searches start at a word boundary, so "cs" doesn't match "economics".
    return terms.every(t => t.length <= 2 ? words.some(w => w.startsWith(t)) : searchable.includes(t));
  });
}

export interface MajorSelect {
  sync: () => void;
  close: () => void;
}

export function enhanceMajorSelect(select: HTMLSelectElement, load: () => unknown): MajorSelect {
  const nativeOptions = [...select.options].map((o, index) => {
    const area = o.dataset.kind === "area";
    return {
      id: String(index),
      value: o.value,
      label: o.textContent!.trim(),
      group: o.value === "" ? undefined : area ? "Broad areas" : "Majors",
      index,
    };
  });
  const unique = nativeOptions;
  const collator = new Intl.Collator("en-US", { sensitivity: "base" });
  const options = [
    ...unique.filter(o => !o.group),
    ...unique.filter(o => o.group === "Majors").sort((a, b) => collator.compare(a.label, b.label)),
    ...unique.filter(o => o.group === "Broad areas").sort((a, b) => collator.compare(a.label, b.label)),
  ];

  const wrap = document.createElement("div");
  wrap.className = "major-combobox";
  const input = document.createElement("input");
  input.type = "text";
  input.id = select.id + "-search";
  input.className = "major-combobox-input";
  input.placeholder = "Search majors";
  input.setAttribute("spellcheck", "false");
  input.setAttribute("autocapitalize", "off");
  input.setAttribute("autocorrect", "off");
  input.setAttribute("enterkeyhint", "done");

  const clear = document.createElement("button");
  clear.type = "button";
  clear.className = "major-combobox-clear";
  clear.textContent = "×";
  clear.setAttribute("aria-label", "Clear major");
  clear.title = "Clear major";

  const chevron = document.createElement("span");
  chevron.className = "major-combobox-chevron";
  chevron.setAttribute("aria-hidden", "true");
  chevron.innerHTML = '<svg viewBox="0 0 12 12" focusable="false"><path d="M2 4.5 6 8l4-3.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
  chevron.addEventListener("mousedown", e => e.preventDefault());
  chevron.addEventListener("click", () => {
    if (combobox.isOpen()) combobox.close();
    else if (document.activeElement === input) combobox.open();
    else input.focus();
  });

  const list = document.createElement("ul");
  list.id = select.id + "-options";
  list.className = "combobox-list major-combobox-list";
  list.hidden = true;
  list.setAttribute("aria-label", "Majors and broad areas");
  wrap.append(input, clear, chevron, list);
  select.after(wrap);
  select.hidden = true;
  const label = document.querySelector<HTMLLabelElement>('label[for="' + select.id + '"]');
  if (label) label.htmlFor = input.id;

  const current = () => options.find(o => o.index === select.selectedIndex);
  const selectedText = () => current()?.label ?? "All majors";

  function position() {
    const rect = input.getBoundingClientRect();
    const vv = window.visualViewport;
    const top = vv ? vv.offsetTop : 0;
    const bottom = top + (vv ? vv.height : window.innerHeight);
    const below = bottom - rect.bottom - 12;
    const above = rect.top - top - 12;
    const desired = Math.min(360, (bottom - top) * 0.55);
    const needed = Math.min(desired, list.scrollHeight + 2);
    const up = below < Math.min(needed, 240) && above > below;
    wrap.classList.toggle("opens-up", up);
    const available = up ? above : below;
    list.style.maxHeight = Math.floor(Math.max(88, Math.min(desired, available))) + "px";
  }

  function reposition() {
    if (combobox.isOpen()) position();
  }

  let previous = select.value;
  function sync() {
    clear.hidden = select.value === "";
    chevron.hidden = select.value !== "";
    if (previous !== select.value) {
      previous = select.value;
      combobox.close();
    }
    combobox.refresh();
  }

  function setValue(index: number) {
    const value = select.options[index]!.value;
    const changed = select.value !== value;
    previous = value;
    select.selectedIndex = index;
    clear.hidden = value === "";
    chevron.hidden = value !== "";
    if (changed) select.dispatchEvent(new Event("change", { bubbles: true }));
    combobox.close();
    sync();
  }

  const combobox = createCombobox({
    input,
    list,
    getOptions: () => options,
    filterOptions: filterMajors,
    limit: Infinity,
    emptyText: "No matching majors",
    clearOnSelect: false,
    selectedText,
    onOpen: () => {
      load();
      position();
    },
    onSelect: o => {
      const found = options.find(x => x.id === o.id);
      if (found) setValue(found.index);
    },
  });

  input.addEventListener("focus", () => { load(); });
  clear.addEventListener("pointerdown", e => e.preventDefault());
  clear.addEventListener("click", () => {
    setValue(0);
    combobox.close();
    // Return focus without reopening the dropdown.
    restoringFocus = true;
    input.focus();
    restoringFocus = false;
    combobox.close();
  });
  let restoringFocus = false;
  const stop = (e: FocusEvent) => {
    if (restoringFocus) e.stopImmediatePropagation();
  };
  // Capture runs before the combobox's own focus handler.
  wrap.addEventListener("focus", stop, true);

  window.addEventListener("resize", reposition);
  window.visualViewport?.addEventListener("resize", reposition);
  window.addEventListener("scroll", e => {
    if (e.target !== list) reposition();
  }, true);

  clear.hidden = select.value === "";
  chevron.hidden = select.value !== "";
  combobox.refresh();

  return { sync, close: combobox.close };
}
