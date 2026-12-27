import SubmissionRow from "@/components/portal-desk/SubmissionRow";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Panel from "@/components/ui-kit/Panel";
import { useSubmissions } from "@/lib/portal/usePortal";

export default function SubmissionList({ group, title, empty }) {
  const { data, error } = useSubmissions(group);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <div className="h-40 animate-pulse rounded-xl bg-muted" />;
  return (
    <Panel title={title} meta={data.items.length ? String(data.items.length) : ""}>
      {data.items.length === 0 && <p className="px-5 py-4 text-[13px] text-muted-foreground">{empty}</p>}
      <ul className="divide-y divide-border">
        {data.items.map((item) => (
          <SubmissionRow key={item.id} item={item} />
        ))}
      </ul>
      {data.hidden > 0 && <p className="border-t border-border px-5 py-3 text-[12px] text-muted-foreground">{data.hidden} more from restricted records or other branches.</p>}
    </Panel>
  );
}
