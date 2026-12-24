// Browser client for the hospital API (src/app/api/hospital/[module]/[action]/route.js).
//
//   export const listPatients = action("patients", "listPatients");
//   const { items } = await listPatients({ data: { query: "ade" } });
//
// The session cookie rides along automatically; errors come back as Error objects carrying
// `status` and `code`, so `error.message` is the server's readable message.

export class ApiError extends Error {
  constructor(message, { status = 500, code = "ERROR", issues } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

export async function postJson(url, body, { signal } = {}) {
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
      signal,
    });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new ApiError("Can't reach the server. Check your connection and try again.", { status: 0, code: "NETWORK" });
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = payload?.error || {};
    throw new ApiError(error.message || response.statusText || "Something went wrong.", {
      status: error.status || response.status,
      code: error.code,
      issues: error.issues,
    });
  }
  return payload;
}

export function action(module, name) {
  const call = async ({ data, signal } = {}) => {
    const payload = await postJson(`/api/hospital/${module}/${name}`, { data }, { signal });
    return payload.result;
  };
  call.actionName = `${module}.${name}`;
  return call;
}

// Kept as a hook for symmetry with React Query call sites: `const save = useAction(saveSettings)`.
export function useAction(fn) {
  return fn;
}
