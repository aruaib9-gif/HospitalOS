"use client";

import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo } from "react";
import { postJson } from "@/lib/rpc";
import { currentPath } from "@/lib/authReturnTo";

/**
 * The visitor, resolved once per page load from the session cookie (GET /api/auth/me) and
 * cached in the QueryClient. Resolves to `{ user }`; an anonymous visitor is `{ user: null }`.
 * An outage rejects instead, so it is never cached as "signed out".
 */
export const authQuery = queryOptions({
  queryKey: ["auth", "me"],
  queryFn: async () => {
    const response = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" });
    if (!response.ok) throw new Error("Failed to load session");
    const payload = await response.json();
    return { user: payload.user ?? null };
  },
  staleTime: Infinity,
  retry: 1,
});

const AuthContext = createContext(null);

// The workspace session id SessionGuard keeps for this tab.
export const WORKSPACE_SESSION_KEY = "hos.session";
const CHANNEL = "hos-auth";
const SIGNED_OUT_URL = "/login?signedOut=1";

// Patient data kept on this computer between page loads (triage drafts, open patient charts).
// A hospital workstation is shared, so none of it outlives the person who typed it.
function clearLocalPatientData() {
  try {
    window.sessionStorage.removeItem(WORKSPACE_SESSION_KEY);
    for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
      const key = window.localStorage.key(i);
      if (key && (key.startsWith("hos.triage.") || key === "hos_open_patients")) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // Storage can be unavailable (private mode); there is then nothing to clear.
  }
}

function broadcast(message) {
  try {
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage(message);
    channel.close();
  } catch {
    // Older browsers: other tabs find out at their next heartbeat.
  }
}

// Public pages a signed-out tab may stay on.
const PUBLIC_PATHS = ["/", "/login", "/register", "/forgot-password", "/reset-password", "/mfa", "/portal/activate", "/portal/arrive"];
const PUBLIC_PREFIXES = ["/j/", "/display/", "/verify/"]; // ticket page, waiting-room screen, certificate check
const isPublicPath = (path) => PUBLIC_PATHS.includes(path) || PUBLIC_PREFIXES.some((prefix) => path.startsWith(prefix));

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const { data, error, isPending } = useQuery(authQuery);

  // Another tab signed out (or in as someone else): this tab follows, so no screen of patient
  // data is left open under a session that has ended.
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return undefined;
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = (event) => {
      if (event.data?.type !== "signed-out") return;
      clearLocalPatientData();
      if (isPublicPath(window.location.pathname)) {
        // Reset, not clear: clear() detaches the page's live queries, so it kept showing the old
        // account. Reset drops every cached result and refetches what is on screen, so the page
        // sees it is signed out (/mfa then sends the person to sign in).
        queryClient.resetQueries().catch(() => {});
      } else {
        queryClient.clear();
        window.location.replace(SIGNED_OUT_URL);
      }
    };
    return () => channel.close();
  }, [queryClient]);

  const value = useMemo(
    () => ({
      user: data?.user ?? null,
      isAuthenticated: !!data?.user,
      isLoadingAuth: isPending,
      authError: error ? { type: "unknown", message: error.message ?? "Failed to load session" } : null,
      refresh: () => queryClient.fetchQuery({ ...authQuery, staleTime: 0 }),
      // Signs out: ends the sign-in on the server (with `everywhere`, on every device), clears
      // this computer's cached patient data, signs out the other tabs and replaces the page with
      // the sign-in page (or `to`), so Back does not return to the workspace.
      logout: async ({ to = SIGNED_OUT_URL, everywhere = false } = {}) => {
        let sessionId;
        try {
          sessionId = window.sessionStorage.getItem(WORKSPACE_SESSION_KEY) || undefined;
        } catch {
          sessionId = undefined;
        }
        let ok = true;
        try {
          await postJson("/api/auth/logout", { everywhere, sessionId });
        } catch (err) {
          // Offline: the server could not be told. Signing out locally still protects this
          // screen, and an expired or missing cookie needs nothing more.
          ok = err?.status === 401;
        }
        queryClient.clear();
        clearLocalPatientData();
        broadcast({ type: "signed-out" });
        const url = new URL(to, window.location.origin);
        if (!ok) url.searchParams.set("offline", "1");
        window.location.replace(url.pathname + url.search);
      },
      // Full-page sign-in with the current page as the way back.
      navigateToLogin: () => {
        const back = currentPath();
        window.location.href = back && back !== "/dashboard" ? `/login?returnTo=${encodeURIComponent(back)}` : "/login";
      },
    }),
    [data, error, isPending, queryClient],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}
