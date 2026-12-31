  const heroes = JSON.parse(document.getElementById("hero-data")?.textContent || "{}");
  const table = document.querySelector<HTMLTableSectionElement>("#sample-table tbody")!;
  const buttons = document.querySelectorAll<HTMLButtonElement>("[data-residency]");

  function setResidency(mode: "in" | "out") {
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.residency === mode));
    const rows = Array.from(table.rows);
    rows.sort((a, b) => Number(a.cells[0]!.dataset[mode]) - Number(b.cells[0]!.dataset[mode]));
    for (const row of rows) {
      const rank = row.cells[0]!;
      rank.textContent = rank.dataset[mode] || "—";
      const cost = row.querySelector<HTMLElement>(".cost-value")!;
      cost.textContent = cost.dataset[mode] || "—";
      const payback = row.querySelector<HTMLElement>(".payback")!;
      payback.querySelector<HTMLElement>(".payback-value")!.textContent = payback.dataset[mode] || "—";
      payback.querySelector<HTMLElement>(".payback-bar")!.style.width = payback.getAttribute("data-" + mode + "-width") + "%";
      payback.classList.toggle("is-long", payback.getAttribute("data-" + mode + "-long") === "true");
      table.appendChild(row);
    }
    document.getElementById("hero-number")!.textContent = heroes[mode].payback;
    document.getElementById("hero-college")!.textContent = heroes[mode].name;
    document.getElementById("hero-cost")!.textContent = heroes[mode].cost;
    document.getElementById("hero-residency")!.textContent = mode === "in" ? "In-state" : "Out-of-state";
  }
  for (const button of buttons) {
    button.addEventListener("click", () => setResidency(button.dataset.residency === "out" ? "out" : "in"));
  }
