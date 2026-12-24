"use client";

import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useMemo } from "react";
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

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const { data, error, isPending } = useQuery(authQuery);

  const value = useMemo(
    () => ({
      user: data?.user ?? null,
      isAuthenticated: !!data?.user,
      isLoadingAuth: isPending,
      authError: error ? { type: "unknown", message: error.message ?? "Failed to load session" } : null,
      refresh: () => queryClient.fetchQuery({ ...authQuery, staleTime: 0 }),
      // Ends the session and reloads into the sign-in page (or `to`).
      logout: async (to = "/login") => {
        try {
          await postJson("/api/auth/logout", {});
        } catch {
          // The cookie may already be gone; signing out locally still works.
        }
        queryClient.clear();
        window.location.href = to;
      },
      // Full-page sign-in with the current page as the way back.
      navigateToLogin: () => {
        const back = currentPath();
        window.location.href = back && back !== "/" ? `/login?returnTo=${encodeURIComponent(back)}` : "/login";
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
