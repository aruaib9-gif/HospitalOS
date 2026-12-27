import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import { formatDateTime } from "@/lib/hospital/format";
import { cn } from "@/lib/utils";

export default function InboxMessage({ message: m, canSave, busy, onOpen, onSave }) {
  const staff = m.side === "staff";
  return (
    <li className={cn("max-w-[85%] rounded-xl border px-4 py-3 text-[13px]", staff ? "ml-auto border-transparent bg-accent" : "border-border bg-card")}>
      <p className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
        <span className="font-medium text-foreground">{m.by}</span>
        {formatDateTime(m.at)}
        {m.urgent.length > 0 && <StatusPill tone="danger">Mentions {m.urgent.join(", ")}</StatusPill>}
      </p>
      <p className="mt-1.5 whitespace-pre-wrap break-words leading-relaxed">{m.body}</p>
      {m.files.length > 0 && (
        <div className="mt-2 space-y-1">
          {m.files.map((name, index) => (
            <button key={`${name}-${index}`} type="button" disabled={busy} onClick={() => onOpen(m.id, index)} className="block break-all text-left font-medium text-primary underline">
              {name}
            </button>
          ))}
          <p className="text-[12px] text-muted-foreground">File types were checked. Files were not scanned for viruses.</p>
        </div>
      )}
      {staff && m.saved && <p className="mt-2 text-[12px] text-muted-foreground">Saved to the patient's record</p>}
      {staff && !m.saved && canSave && (
        <Button variant="outline" size="sm" className="mt-2" disabled={busy} onClick={() => onSave(m.id)}>
          Save to record
        </Button>
      )}
    </li>
  );
}
