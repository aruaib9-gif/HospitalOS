// Builds a URL from a route pattern and its params: toHref("/patients/$patientId", { patientId: "42" })
// -> "/patients/42". Server responses describe links this way (e.g. timeline items).
export function toHref(to, params = {}) {
  return String(to || "/").replace(/\$(\w+)/g, (_m, name) => encodeURIComponent(params?.[name] ?? ""));
}

// Adds a query string: withSearch("/portal/bills", { person: "42" }) -> "/portal/bills?person=42".
// Empty values are left out.
export function withSearch(path, search = {}) {
  const query = new URLSearchParams(Object.entries(search).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [k, String(v)])).toString();
  return query ? `${path}${path.includes("?") ? "&" : "?"}${query}` : path;
}
