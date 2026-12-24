// Builds a URL from a route pattern and its params: toHref("/patients/$patientId", { patientId: "42" })
// -> "/patients/42". Server responses describe links this way (e.g. timeline items).
export function toHref(to, params = {}) {
  return String(to || "/").replace(/\$(\w+)/g, (_m, name) => encodeURIComponent(params?.[name] ?? ""));
}
