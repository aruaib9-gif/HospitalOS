import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { to: "/workforce", label: "Overview", exact: true },
  { to: "/workforce/credentials", label: "Credentials", perm: "credential.view" },
  { to: "/workforce/roster", label: "Rosters", perm: "roster.view" },
  { to: "/workforce/requests", label: "Leave & swaps" },
  { to: "/workforce/attendance", label: "Attendance" },
  { to: "/workforce/settings", label: "Setup", perm: "workforce.settings" },
];

export default function WorkforceNav({ permissions = [] }) {
  const pathname = usePathname();
  const allowed = TABS.filter((t) => !t.perm || permissions.includes(t.perm));

  return (
    <nav className="flex flex-wrap items-center gap-1 border-b border-border pb-2" aria-label="Workforce">
      {allowed.map((tab) => {
        const active = tab.exact ? pathname === tab.to : pathname.startsWith(tab.to);
        return (
          <Link
            key={tab.to}
            href={tab.to}
            className={cn(
              "rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors",
              active
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}