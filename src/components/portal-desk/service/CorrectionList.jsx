import CorrectionRow from "@/components/portal-desk/service/CorrectionRow";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Panel from "@/components/ui-kit/Panel";
import { useCorrections } from "@/lib/portal/useService";

export default function CorrectionList() {
  const { data, error } = useCorrections();
  if (error) return <ErrorNote error={error} />;
  if (!data) return <div className="h-32 animate-pulse rounded-xl bg-muted" />;
  return (
    <Panel title="Corrections for you to decide" meta={data.items.length ? String(data.items.length) : ""}>
      {data.items.length === 0 && <p className="px-5 py-4 text-[13px] text-muted-foreground">Nothing is waiting.</p>}
      <ul className="divide-y divide-border">
        {data.items.map((item) => (
          <CorrectionRow key={item.id} item={item} />
        ))}
      </ul>
      {data.hidden > 0 && <p className="border-t border-border px-5 py-3 text-[12px] text-muted-foreground">{data.hidden} more from restricted records or other branches. Ask the records team to give them to someone else.</p>}
    </Panel>
  );
}
