import { Paperclip } from "lucide-react";
import { formatDateTime } from "@/lib/hospital/format";

export default function MessageBubble({ message, mine, busy, onOpen }) {
  return (
    <li className={`max-w-[92%] rounded-xl border px-4 py-3 ${mine ? "ml-auto border-transparent bg-accent" : "border-border bg-card"}`}>
      <p className="text-[14px] text-muted-foreground">
        {mine ? "You" : message.by}, {formatDateTime(message.at)}
      </p>
      <p className="mt-1 whitespace-pre-wrap break-words">{message.body}</p>
      {message.files.map((name, index) => (
        <button key={`${name}-${index}`} type="button" disabled={busy} onClick={() => onOpen(index)} className="mt-2 flex min-h-11 items-center gap-2 text-left text-[15px] font-medium text-primary underline">
          <Paperclip className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="break-all">{name}</span>
        </button>
      ))}
    </li>
  );
}
