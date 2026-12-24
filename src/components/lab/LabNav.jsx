import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { to: "/lab", label: "Collection", exact: true },
  { to: "/lab/bench", label: "Bench" },
  { to: "/lab/validate", label: "Validation" },
  { to: "/lab/alerts", label: "Critical alerts" },
];

export default function LabNav({ alerts = 0 }) {
  const pathname = usePathname();

  return (
    <nav
      className="flex flex-wrap items-center gap-1 border-b border-border pb-2"
      aria-label="Laboratory sections"
    >
      {ITEMS.map((item) => {
        const active = item.exact ? pathname === item.to : pathname.startsWith(item.to);
        return (
          <Link
            key={item.to}
            href={item.to}
            className={
              active
                ? "rounded-md bg-muted px-2.5 py-1.5 text-[12px] font-medium text-foreground"
                : "rounded-md px-2.5 py-1.5 text-[12px] text-muted-foreground hover:bg-muted hover:text-foreground"
            }
          >
            {item.label}
            {item.to === "/lab/alerts" && alerts > 0 && (
              <span className="ml-1.5 rounded-full bg-[hsl(var(--critical))] px-1.5 font-mono text-[10px] text-white tnum">
                {alerts}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}