"use client";

import { useEffect } from "react";
import { Loader2 } from "lucide-react";
import AppShell from "@/components/shell/AppShell";
import { DefaultCatchBoundary } from "@/components/DefaultCatchBoundary";
import { useAuth } from "@/lib/AuthContext";

// Every page under (app) needs a signed-in user. The session is resolved in the browser, so
// nothing personal is ever rendered on the server; a signed-out visitor goes to /login and
// comes back here afterwards. (The API checks the session again on every call.)
export default function SignedInLayout({ children }) {
  const { user, isLoadingAuth, authError, navigateToLogin, refresh } = useAuth();

  useEffect(() => {
    if (!isLoadingAuth && !authError && !user) navigateToLogin();
  }, [isLoadingAuth, authError, user, navigateToLogin]);

  if (authError) return <DefaultCatchBoundary error={authError} reset={refresh} />;

  if (isLoadingAuth || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Loading" />
      </div>
    );
  }

  return <AppShell>{children}</AppShell>;
}
