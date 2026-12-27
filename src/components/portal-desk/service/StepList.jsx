import Panel from "@/components/ui-kit/Panel";
import { formatDateTime } from "@/lib/hospital/format";

export default function StepList({ history }) {
  return (
    <Panel title="What the patient sees">
      <ol className="divide-y divide-border">
        {history.map((step, index) => (
          <li key={index} className="px-5 py-3 text-[13px]">
            <p className="whitespace-pre-wrap">{step.text}</p>
            <p className="text-[12px] text-muted-foreground">{formatDateTime(step.at)}</p>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
