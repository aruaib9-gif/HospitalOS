import Link from "next/link";
import RecordList from "@/components/portal/RecordList";
import { formatMoney } from "@/lib/hospital/format";
import { dayOf } from "@/lib/hospital/accountCore";
import { longDay } from "@/lib/portal/dates";
import { withSearch } from "@/lib/href";

export const billState = (b) => (b.confirming ? "Confirming payment" : b.balance_kobo > 0 ? `${formatMoney(b.balance_kobo)} to pay` : b.total_kobo > 0 ? "Paid" : "Nothing to pay");

export default function BillList({ person, bills }) {
  return (
    <RecordList
      title="Bills"
      empty="No bills yet."
      items={bills}
      render={(b) => (
        <Link href={withSearch(`/portal/bills/${b.id}`, { person: person.id })} className="block min-h-12">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-[17px] font-medium text-primary underline">{longDay(dayOf(b.at))}</span>
            <span className={b.balance_kobo > 0 ? "tnum font-medium" : "text-muted-foreground"}>{billState(b)}</span>
          </span>
          <span className="block text-[15px] text-muted-foreground">
            {b.lines[0]?.name}
            {b.lines.length > 1 && ` and ${b.lines.length - 1} more`}
          </span>
        </Link>
      )}
    />
  );
}
