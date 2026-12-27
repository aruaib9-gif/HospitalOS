import Link from "next/link";
import StatusPill from "@/components/ui-kit/StatusPill";
import { formatDateTime } from "@/lib/hospital/format";
import { CATEGORIES, ageText } from "@/lib/portal/serviceCore";

export default function InboxRow({ item }) {
  return (
    <li>
      <Link href={`/patient-messages/${item.id}`} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-5 py-3.5 hover:bg-muted/60">
        <span className="min-w-0 flex-1 basis-64">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[13.5px] font-medium">{item.who}</span>
            {item.priority && <StatusPill tone="danger">Priority</StatusPill>}
            {item.late && <StatusPill tone="warning">Overdue</StatusPill>}
          </span>
          <span className="block truncate text-[13px]">{item.subject}</span>
          <span className="block text-[12px] text-muted-foreground">
            {[item.mrn, CATEGORIES[item.category], item.team, item.wants && `for ${item.wants}`].filter(Boolean).join(", ")}
          </span>
        </span>
        <span className="text-right text-[12px] text-muted-foreground">
          {item.waiting ? (
            <>
              <span className="block text-[13px] font-medium text-foreground">Waiting {ageText(item.since, Date.now())}</span>
              Due {formatDateTime(item.due_at)}
            </>
          ) : (
            <>
              <span className="block capitalize">{item.status === "open" ? "Answered" : item.status}</span>
              {formatDateTime(item.since)}
            </>
          )}
        </span>
      </Link>
    </li>
  );
}
