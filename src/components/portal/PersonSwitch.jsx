import Link from "next/link";
import { usePathname } from "next/navigation";
import { PROXY_TYPES, SCOPES } from "@/lib/portal/portalCore";
import { cn } from "@/lib/utils";
import { withSearch } from "@/lib/href";

// "People I manage": always shows whose record is open.
export default function PersonSwitch({ people, current }) {
  const path = usePathname();
  if (people.length < 2) return null;
  return (
    <nav aria-label="Whose record" className="grid gap-2 sm:grid-cols-2">
      {people.map((p) => (
        <Link
          key={p.id}
          href={withSearch(path, { person: p.id })}
          aria-current={p.id === current.id ? "true" : undefined}
          className={cn("block min-h-12 rounded-xl border bg-card px-4 py-3", p.id === current.id ? "border-primary ring-1 ring-primary" : "border-border")}>
          <span className="block text-[16px] font-medium">{p.relation === "self" ? `${p.name} (me)` : p.name}</span>
          <span className="block text-[14px] text-muted-foreground">{p.relation === "self" ? p.facility : `${PROXY_TYPES[p.relation]}, ${SCOPES[p.scope].toLowerCase()}`}</span>
        </Link>
      ))}
    </nav>
  );
}
