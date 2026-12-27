import PortalError from "@/components/portal/PortalError";
import RecordList from "@/components/portal/RecordList";
import { formatDateTime } from "@/lib/hospital/format";
import { usePersonRecord, usePortalText } from "@/lib/portal/usePortal";

export default function PersonRecord({ person }) {
  const { t } = usePortalText();
  const { data, error } = usePersonRecord(person.id);
  if (error) return <PortalError error={error} />;
  if (!data) return <div className="h-48 animate-pulse rounded-xl bg-muted" />;

  return (
    <div className="space-y-8">
      {data.notes.map((note) => (
        <p key={note} className="rounded-xl bg-muted px-4 py-3 text-[15px]">
          {note}
        </p>
      ))}
      {person.scope === "full" && (
        <RecordList
          title={t.visits}
          empty="No visits yet."
          items={data.visits}
          render={(v) => (
            <>
              <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-[16px] font-medium">{v.department}</span>
                <span className="text-[14px] text-muted-foreground">{formatDateTime(v.at)}</span>
              </p>
              <p className="text-[15px] text-muted-foreground">{v.with}</p>
            </>
          )}
        />
      )}
    </div>
  );
}
