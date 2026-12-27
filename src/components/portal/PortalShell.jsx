"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { LogOut } from "lucide-react";
import LanguagePicker from "@/components/portal/LanguagePicker";
import useIdleSignOut from "@/components/portal/useIdleSignOut";
import { endPortalSession } from "@/lib/portal/portalPatient";
import { signInAgain, usePortalAction, usePortalText } from "@/lib/portal/usePortal";
import { withSearch } from "@/lib/href";
import { cn } from "@/lib/utils";

const TABS = [
  { to: "/portal", key: "home", exact: true },
  { to: "/portal/appointments", key: "appointments" },
  { to: "/portal/messages", key: "messages" },
  { to: "/portal/bills", key: "bills" },
  { to: "/portal/results", key: "results" },
  { to: "/portal/medicines", key: "medicines" },
  { to: "/portal/documents", key: "documents" },
  { to: "/portal/profile", key: "profile" },
  { to: "/portal/people", key: "people" },
];

const isOpen = (tab, path) => path === tab.to || (!tab.exact && path.startsWith(`${tab.to}/`));

export default function PortalShell({ children }) {
  useIdleSignOut();
  const { language, choose, t } = usePortalText();
  const signOut = usePortalAction(endPortalSession);
  const nav = useRef(null);
  const path = usePathname();
  const person = useSearchParams().get("person");
  // The menu is wider than a phone, so the open tab is brought into view.
  useEffect(() => {
    const tab = nav.current.querySelector('[aria-current="page"]');
    if (tab) nav.current.scrollLeft = tab.offsetLeft - nav.current.offsetLeft - (nav.current.clientWidth - tab.offsetWidth) / 2;
  }, [path, language]);

  return (
    <div className="min-h-screen bg-background text-[16px]">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 pt-3">
          <p className="text-[17px] font-semibold">Patient portal</p>
          <button
            type="button"
            onClick={() => signOut.mutate({}, { onSettled: () => signInAgain("/portal") })}
            className="inline-flex h-11 items-center gap-2 rounded-lg px-2 text-[15px] font-medium text-primary"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign out
          </button>
        </div>
        <nav ref={nav} aria-label="Portal" className="mx-auto flex max-w-2xl gap-1 overflow-x-auto px-2">
          {TABS.map((tab) => (
            <Link
              key={tab.to}
              href={withSearch(tab.to, { person })}
              aria-current={isOpen(tab, path) ? "page" : undefined}
              className={cn("flex h-12 shrink-0 items-center border-b-2 px-3 text-[16px] font-medium", isOpen(tab, path) ? "border-primary text-primary" : "border-transparent text-muted-foreground")}
            >
              {t[tab.key]}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-2xl space-y-6 px-4 py-6">{children}</main>
      <footer className="mx-auto max-w-2xl space-y-3 px-4 pb-10">
        <p className="text-[14px] text-muted-foreground">{t.help}</p>
        <LanguagePicker language={language} onChange={choose} />
      </footer>
    </div>
  );
}
