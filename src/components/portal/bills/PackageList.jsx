import Link from "next/link";
import RecordList from "@/components/portal/RecordList";
import { formatMoney } from "@/lib/hospital/format";
import { longDay } from "@/lib/portal/dates";
import { withSearch } from "@/lib/href";

export default function PackageList({ person, packages }) {
  if (!packages.length) return null;
  return (
    <RecordList
      title="Packages"
      items={packages}
      render={(p) => (
        <Link href={withSearch(`/portal/packages/${p.id}`, { person: person.id })} className="block min-h-12">
          <span className="block text-[17px] font-medium text-primary underline">{p.name}</span>
          <span className="block text-[15px] text-muted-foreground">
            {p.status === "ended" ? "Ended" : `Valid until ${longDay(p.valid_to)}`}
            {p.next && `. Next payment ${formatMoney(p.next.left_kobo)}, ${longDay(p.next.due_date)}`}
          </span>
        </Link>
      )}
    />
  );
}
