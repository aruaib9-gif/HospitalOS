import Link from "next/link";
import { toHref } from "@/lib/href";
import {
  Activity,
  FileText,
  FlaskConical,
  MessageSquare,
  Paperclip,
  PenLine,
  Stethoscope,
} from "lucide-react";
import { formatDateTime } from "@/lib/hospital/format";
import Empty from "@/components/ui-kit/Empty";
import StatusPill from "@/components/ui-kit/StatusPill";

const KIND = {
  encounter: { icon: Stethoscope, label: "Visit", tone: "primary" },
  note: { icon: FileText, label: "Note", tone: "success" },
  result: { icon: FlaskConical, label: "Result", tone: "info" },
  document: { icon: Paperclip, label: "Document", tone: "neutral" },
  communication: { icon: MessageSquare, label: "Communication", tone: "info" },
  amendment: { icon: PenLine, label: "Correction", tone: "warning" },
  diagnosis: { icon: Activity, label: "Diagnosis", tone: "warning" },
};

export default function Timeline({ items }) {
  if (!items?.length) {
    return (
      <Empty
        title="Nothing in the record yet"
        hint="Visits, signed notes, results and documents appear here as they happen."
        icon={Stethoscope}
      />
    );
  }

  return (
    <ol className="relative divide-y divide-border">
      {items.map((item) => {
        const meta = KIND[item.kind] || KIND.document;
        const Icon = meta.icon;
        const body = (
          <>
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted">
              <Icon className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={2} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-2">
                <span className="text-[12.5px] font-medium">{item.title}</span>
                <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
              </span>
              <span className="mt-0.5 block text-[11.5px] leading-relaxed text-muted-foreground">
                {item.subtitle || "—"}
                {item.meta ? ` · ${item.meta}` : ""}
              </span>
              {item.body && <span className="mt-1 block whitespace-pre-wrap break-words text-[12.5px] leading-relaxed">{item.body}</span>}
            </span>
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground tnum">
              {formatDateTime(item.at)}
            </span>
          </>
        );

        return (
          <li key={`${item.kind}-${item.id}`} className="px-4">
            {item.link ? (
              <Link
                href={toHref(item.link.to, item.link.params)}
                className="flex items-start gap-3 py-3 transition-colors hover:bg-muted/50"
              >
                {body}
              </Link>
            ) : (
              <div className="flex items-start gap-3 py-3">{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}