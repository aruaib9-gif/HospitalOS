"use client";

// Where a reception code (typed or scanned) becomes access. Opens signed out.
import { useEffect } from "react";
import Link from "next/link";
import ActivateForm, { CODE_KEY } from "@/components/portal/ActivateForm";
import LanguagePicker from "@/components/portal/LanguagePicker";
import { useAuth } from "@/lib/AuthContext";
import { signInAgain, usePortalText } from "@/lib/portal/usePortal";
import { withSearch } from "@/lib/href";

const BACK = { returnTo: "/portal/activate" };
const button = "flex h-14 w-full items-center justify-center rounded-lg text-[17px] font-medium";

function ActivatePage() {
  const { user, isLoadingAuth } = useAuth();
  const { language, choose, t } = usePortalText();

  // The scanned code must survive creating an account, and must not stay in the address bar.
  const scanned = typeof window === "undefined" ? "" : window.location.hash.slice(1);
  if (scanned) window.sessionStorage.setItem(CODE_KEY, scanned.slice(0, 20));
  useEffect(() => {
    if (scanned) window.history.replaceState(window.history.state, "", window.location.pathname);
  }, [scanned]);

  return (
    <main className="mx-auto min-h-screen max-w-md space-y-6 bg-background px-5 py-8 text-[16px]">
      <LanguagePicker language={language} onChange={choose} />
      <div>
        <h1 className="text-[28px] font-semibold leading-tight">{t.title}</h1>
        <p className="mt-2 text-[17px] text-muted-foreground">{t.intro}</p>
      </div>
      {isLoadingAuth && <div className="h-40 animate-pulse rounded-xl bg-muted" />}
      {!isLoadingAuth && !user && (
        <div className="space-y-3">
          <p>{t.account}</p>
          <Link href={withSearch("/register", BACK)} className={`${button} bg-primary text-primary-foreground`}>
            {t.create}
          </Link>
          <Link href={withSearch("/login", BACK)} className={`${button} border border-border bg-card`}>
            {t.signIn}
          </Link>
        </div>
      )}
      {user && (
        <>
          <p className="text-[15px] text-muted-foreground">
            Signed in as <span className="break-all text-foreground">{user.email}</span>.{" "}
            <button type="button" onClick={() => signInAgain("/portal/activate")} className="min-h-6 font-medium text-primary underline">
              Not you?
            </button>
          </p>
          <ActivateForm t={t} />
        </>
      )}
      <p className="border-t border-border pt-4 text-[15px] text-muted-foreground">{t.help}</p>
    </main>
  );
}

export default ActivatePage;
