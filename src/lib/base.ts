const base = import.meta.env.BASE_URL.replace(/\/+$/, "");

/** Prefix a root-relative site path with the configured deployment base. */
export function withBase(path: string): string {
  return base + path;
}
