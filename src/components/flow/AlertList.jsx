import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Panel from "@/components/ui-kit/Panel";
import { acknowledgeAlert } from "@/lib/hospital/flowBoard";
import { useFlowAction } from "@/lib/hospital/flowQueries";
import { formatTime } from "@/lib/hospital/format";

export default function AlertList({ alerts, audience }) {
  const done = useFlowAction(acknowledgeAlert);
  if (!alerts.length) return null;
  return (
    <Panel title="Needs attention" meta={`${alerts.length}`}>
      <ErrorNote error={done.error} />
      <ul className="max-h-60 divide-y divide-border overflow-y-auto">
        {alerts.map((a) => (
          <li key={a.id} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
            <span className="shrink-0 text-muted-foreground tnum">{formatTime(a.at)}</span>
            <span className="min-w-0 flex-1">{a.text}</span>
            <Button variant="ghost" size="sm" disabled={done.isPending} onClick={() => done.mutate({ noticeId: a.id, audience })}>
              Done
            </Button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
