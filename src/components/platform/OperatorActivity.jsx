import Empty from "@/components/ui-kit/Empty";
import { formatDateTime } from "@/lib/hospital/format";

export default function OperatorActivity({ items = [] }) {
  if (!items.length) {
    return <Empty title="No operator activity yet" hint="Registering or approving a facility appears here." />;
  }

  return (
    <ul>
      {items.map((item) => (
        <li key={item.id} className="border-b border-border px-5 py-2.5 last:border-b-0">
          <p className="text-[12.5px] leading-relaxed text-foreground">{item.detail}</p>
          <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
            {item.actor_name} · {formatDateTime(item.at)}
          </p>
        </li>
      ))}
    </ul>
  );
}