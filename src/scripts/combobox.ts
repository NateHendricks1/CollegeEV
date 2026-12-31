// Reusable typeahead combobox for a text input plus a listbox.
// Options can carry a group label; consecutive options with the same group render under one group heading.
// Keyboard: ArrowDown/ArrowUp move, Home/End jump, Enter selects, Escape closes, Tab closes.

export interface ComboboxOption {
  id: string;
  label: string;
  /** Secondary line under the label, e.g. city and state. */
  detail?: string;
  /** Optional group heading, e.g. a broad area for majors. */
  group?: string;
  /** Extra text to match against besides the label, group and detail. */
  keywords?: string;
}

export interface ComboboxConfig {
  input: HTMLInputElement;
  list: HTMLElement;
  /** Options available right now. Called each time the list opens or the query changes. */
  getOptions: () => ComboboxOption[];
  onSelect: (option: ComboboxOption) => void;
  emptyText?: string;
  /** Maximum options shown. Default 12. */
  limit?: number;
  /** Clear the input after a selection. Default true. */
  clearOnSelect?: boolean;
  /** Persistent selected text. When set, opening shows every option and closing restores this text. */
  selectedText?: () => string;
  filterOptions?: (options: ComboboxOption[], query: string) => ComboboxOption[];
  onOpen?: () => void;
}

export interface Combobox {
  open: () => void;
  close: () => void;
  isOpen: () => boolean;
  refresh: () => void;
}

export const normalizeText = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("en-US");

export function createCombobox(config: ComboboxConfig): Combobox {
  const { input, list } = config;
  const limit = config.limit ?? 12;
  const emptyText = config.emptyText ?? "No matches";
  const clearOnSelect = config.clearOnSelect ?? true;
  const prefix = (list.id || input.id || "combobox") + "-option-";
  let matches: ComboboxOption[] = [];
  let active = -1;
  let dirty = false;

  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", list.id);
  input.setAttribute("aria-expanded", "false");
  input.setAttribute("autocomplete", "off");
  list.setAttribute("role", "listbox");

  const isOpen = () => !list.hidden;

  function close() {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    active = -1;
    if (config.selectedText) {
      input.value = config.selectedText();
      input.scrollLeft = 0;
    }
    dirty = false;
  }

  function filter(): ComboboxOption[] {
    const query = config.selectedText && !dirty ? "" : input.value;
    if (config.filterOptions) return config.filterOptions(config.getOptions(), query).slice(0, limit);
    const terms = normalizeText(query).trim().split(/\s+/).filter(Boolean);
    return config.getOptions().filter(o => {
      const hay = normalizeText([o.label, o.group ?? "", o.detail ?? "", o.keywords ?? ""].join(" "));
      return terms.every(t => hay.includes(t));
    }).slice(0, limit);
  }

  function item(tag: string, className: string, text?: string) {
    const n = document.createElement(tag);
    n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function render() {
    matches = filter();
    list.replaceChildren();
    if (!matches.length) {
      const empty = item("li", "combobox-empty", emptyText);
      empty.setAttribute("role", "presentation");
      list.append(empty);
      active = -1;
      return;
    }
    let group: string | undefined;
    let groupEl: HTMLElement | null = null;
    matches.forEach((o, i) => {
      const li = item("li", "combobox-option");
      li.id = prefix + i;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", "false");
      const label = item("span", "combobox-label", o.label);
      li.append(label);
      if (config.selectedText && o.label === config.selectedText()) {
        li.classList.add("is-current");
        label.append(item("span", "combobox-current", "✓"), item("span", "sr-only", " (current)"));
        label.querySelector(".combobox-current")!.setAttribute("aria-hidden", "true");
      }
      if (o.detail) li.append(item("span", "combobox-detail", o.detail));
      // Keep the pointer from blurring the input before the click lands (works with touch too).
      li.addEventListener("pointerdown", e => e.preventDefault());
      li.addEventListener("click", () => select(i));
      if (o.group) {
        if (o.group !== group || !groupEl) {
          group = o.group;
          groupEl = item("li", "combobox-group");
          groupEl.setAttribute("role", "group");
          const heading = item("div", "combobox-group-label", o.group);
          heading.setAttribute("role", "presentation");
          const inner = item("ul", "combobox-group-list");
          inner.setAttribute("role", "presentation");
          groupEl.append(heading, inner);
          const gid = prefix + "group-" + i;
          heading.id = gid;
          groupEl.setAttribute("aria-labelledby", gid);
          list.append(groupEl);
        }
        groupEl.querySelector("ul")!.append(li);
      } else {
        group = undefined;
        groupEl = null;
        list.append(li);
      }
    });
    active = 0;
  }

  function mark(scroll = true) {
    const items = [...list.querySelectorAll<HTMLElement>("[role=option]")];
    items.forEach((li, i) => {
      const on = i === active;
      li.classList.toggle("is-active", on);
      li.setAttribute("aria-selected", String(on));
      if (on) {
        input.setAttribute("aria-activedescendant", li.id);
        if (scroll) {
          if (config.selectedText) {
            // Scroll only the dropdown, keeping the surrounding page in place.
            const itemBox = li.getBoundingClientRect();
            const listBox = list.getBoundingClientRect();
            if (itemBox.top < listBox.top + 1) list.scrollTop -= listBox.top + 1 - itemBox.top;
            else if (itemBox.bottom > listBox.bottom - 1) list.scrollTop += itemBox.bottom - (listBox.bottom - 1);
          } else li.scrollIntoView({ block: "nearest" });
        }
      }
    });
    if (active < 0) input.removeAttribute("aria-activedescendant");
  }

  function open() {
    if (input.disabled) return;
    const wasOpen = isOpen();
    render();
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    if (!wasOpen) list.scrollTop = 0;
    config.onOpen?.();
    // Avoid scrolling the page just because a persistent selector was opened.
    if (config.selectedText && !dirty) {
      if (!wasOpen && document.activeElement === input) input.select();
      mark(false);
    } else mark();
  }

  function select(i: number) {
    const option = matches[i];
    if (!option) return;
    if (clearOnSelect) input.value = "";
    close();
    config.onSelect(option);
  }

  function move(step: number) {
    if (!isOpen()) { open(); return; }
    if (!matches.length) return;
    active = (active + step + matches.length) % matches.length;
    mark();
  }

  input.addEventListener("input", () => { dirty = true; open(); });
  input.addEventListener("focus", () => {
    dirty = false;
    open();
    if (config.selectedText) input.select();
  });
  let selectOnMouseUp = false;
  input.addEventListener("mousedown", () => {
    if (config.selectedText && document.activeElement !== input) selectOnMouseUp = true;
  });
  input.addEventListener("mouseup", event => {
    if (selectOnMouseUp) {
      selectOnMouseUp = false;
      event.preventDefault();
      input.select();
    }
  });
  input.addEventListener("click", () => { if (!isOpen()) { dirty = false; open(); } });
  input.addEventListener("keydown", event => {
    switch (event.key) {
      case "ArrowDown": event.preventDefault(); move(1); break;
      case "ArrowUp": event.preventDefault(); move(-1); break;
      case "Home": if (isOpen() && matches.length) { event.preventDefault(); active = 0; mark(); } break;
      case "End": if (isOpen() && matches.length) { event.preventDefault(); active = matches.length - 1; mark(); } break;
      case "Enter":
        if (isOpen() && active >= 0) { event.preventDefault(); select(active); }
        break;
      case "Escape":
        if (isOpen()) { event.preventDefault(); event.stopPropagation(); close(); }
        break;
      case "Tab": close(); break;
    }
  });
  input.addEventListener("blur", () => {
    window.setTimeout(() => {
      if (document.activeElement !== input) close();
    }, 120);
  });
  document.addEventListener("pointerdown", event => {
    if (config.selectedText && isOpen() && !input.contains(event.target as Node) && !list.contains(event.target as Node)) close();
  });

  function refresh() {
    if (!config.selectedText) return;
    if (!isOpen()) {
      input.value = config.selectedText();
    } else if (!dirty) {
      input.value = config.selectedText();
    }
  }

  return { open, close, isOpen, refresh };
}
