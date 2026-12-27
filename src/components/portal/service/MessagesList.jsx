import Link from "next/link";
import PortalError from "@/components/portal/PortalError";
import Button from "@/components/ui-kit/Button";
import { formatDateTime } from "@/lib/hospital/format";
import { useMessages } from "@/lib/portal/useService";
import { withSearch } from "@/lib/href";

const state = (c) => {
  if (c.unread) return "New reply";
  if (c.late) return c.late;
  if (c.status === "resolved") return "Finished";
  if (c.status === "closed") return "Closed";
  return c.due_at ? "Waiting for a reply" : "Answered";
};

export default function MessagesList({ person }) {
  const { data, error, hasNextPage, fetchNextPage, isFetchingNextPage } = useMessages(person.id);
  if (error && !data) return <PortalError error={error} />;
  if (!data) return <div className="h-64 animate-pulse rounded-xl bg-muted" />;
  return (
    <div className="space-y-4">
      {data.open ? (
        <Link href={withSearch("/portal/messages/new", { person: person.id })} className="inline-flex h-12 items-center rounded-lg bg-primary px-6 text-[16px] font-medium text-primary-foreground">
          New message
        </Link>
      ) : (
        <p className="rounded-xl bg-muted px-4 py-3">This hospital does not take messages here yet. Please call or visit.</p>
      )}
      {data.items.length === 0 && data.open && <p className="text-muted-foreground">No messages yet. Write to a team about something that can wait a day or two.</p>}
      {data.items.length > 0 && (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {data.items.map((c) => (
            <li key={c.id}>
              <Link href={withSearch(`/portal/messages/${c.id}`, { person: person.id })} className="block px-4 py-4">
                <span className={`block text-[17px] text-primary underline ${c.unread ? "font-semibold" : "font-medium"}`}>{c.subject}</span>
                <span className="block text-[15px]">{c.team}{c.by_carer && person.relation === "self" && `, from ${c.from}`}</span>
                <span className="block text-[14px] text-muted-foreground">
                  <span className={c.unread || c.late ? "font-medium text-foreground" : ""}>{state(c)}</span>, {formatDateTime(c.at)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {hasNextPage && (
        <Button variant="outline" className="h-12 px-5 text-[16px]" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>
          Show older messages
        </Button>
      )}
    </div>
  );
}
