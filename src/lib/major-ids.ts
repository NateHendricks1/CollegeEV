// Specific majors keep their name slug (computer-science). Broad areas use an "area-" prefix (area-engineering).
// Five specific majors previously shared an id with their broad area; those specific majors now use a "major-" prefix
// (major-psychology, major-biology, major-mathematics, major-english, major-history).

// Every previously unprefixed broad-area id maps to that broad area.
// The ambiguous old URLs ?major=psychology, biology, mathematics, english and history
// resolve to the broad area because that was the first match, and therefore what those URLs displayed before.
// Explicitly choosing a specific major now writes its own unique id to the URL.
const legacyAreaIds = new Map<string, string>(
  [
    "computer-information",
    "engineering",
    "business",
    "social-sciences",
    "psychology",
    "biology",
    "health",
    "mathematics",
    "physical-sciences",
    "english",
    "history",
    "arts",
    "communication",
    "languages",
    "interdisciplinary",
    "natural-resources",
    "education",
    "social-services",
    "area-studies",
    "architecture",
    "liberal-arts",
    "philosophy",
    "agriculture",
    "parks-recreation",
    "family-consumer",
    "security",
  ].map(id => [id, "area-" + id]),
);

export function readMajorParam(p: URLSearchParams): string {
  const id = p.get("major") || "";
  const canonical = legacyAreaIds.get(id);
  if (!canonical) return id;

  // Keep the existing history entry and other parameters, and update the address to the canonical id.
  p.set("major", canonical);
  const search = p.toString().replace(/%2C/g, ",");
  window.history.replaceState(window.history.state, "", window.location.pathname + "?" + search + window.location.hash);
  return canonical;
}
