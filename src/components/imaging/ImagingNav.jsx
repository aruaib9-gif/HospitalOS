import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  { to: "/imaging", label: "Schedule", exact: true },
  { to: "/imaging/worklist", label: "Worklist" },
  { to: "/imaging/reporting", label: "Reporting" },
  { to: "/imaging/alerts", label: "Critical findings" },
  { to: "/imaging/release", label: "Image release" },
  { to: "/imaging/reconcile", label: "Reconciliation" },
  { to: "/imaging/dose", label: "Dose" },
  { to: "/imaging/catalog", label: "Catalogue" },
];

export default function ImagingNav({ counts }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-wrap items-center gap-1 border-b border-border pb-2" aria-label="Radiology">
      {LINKS.map(({ to, label, exact }) => {
        const active = exact ? pathname === to : pathname.startsWith(to);
        const badge = to === "/imaging/alerts" ? counts?.critical : null;
        return (
          <Link
            key={to}
            href={to}
            className={cn(
              "rounded-lg px-2.5 py-1.5 text-[12.5px] transition-colors",
              active
                ? "bg-primary/10 font-medium text-primary"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {label}
            {badge > 0 && (
              <span className="ml-1.5 rounded-full bg-[hsl(var(--critical))] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-white">
                {badge}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}