import Link from "next/link";
import Empty from "@/components/ui-kit/Empty";
import StatusPill from "@/components/ui-kit/StatusPill";

const KIND = {
  approval: { label: "Approval", tone: "warning" },
  billing: { label: "Billing", tone: "danger" },
  trial: { label: "Trial", tone: "info" },
  suspended: { label: "Suspended", tone: "danger" },
};

export default function AttentionQueue({ items = [] }) {
  if (!items.length) {
    return (
      <Empty
        title="Nothing needs attention"
        hint="Every facility is approved and its subscription is current."
      />
    );
  }

  return (
    <ul>
      {items.map((item) => (
        <li
          key={item.id}
          className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3 last:border-b-0"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="truncate text-[13px] font-medium text-foreground">{item.name}</p>
              <StatusPill tone={KIND[item.kind]?.tone || "neutral"}>
                {KIND[item.kind]?.label || item.kind}
              </StatusPill>
            </div>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">{item.detail}</p>
          </div>
          <Link
            href="/platform/facilities"
            className="text-[12px] font-medium text-primary hover:underline"
          >
            Open facility
          </Link>
        </li>
      ))}
    </ul>
  );
}