import { useState } from "react";
import Button from "@/components/ui-kit/Button";

// One person and one way to end their access, asked twice.
export default function AccessRow({ name, detail, action, question, onConfirm, busy }) {
  const [asking, setAsking] = useState(false);
  return (
    <li className="px-4 py-3">
      <p className="text-[16px] font-medium">{name}</p>
      <p className="text-[15px] text-muted-foreground">{detail}</p>
      {action && !asking && (
        <button type="button" onClick={() => setAsking(true)} className="h-11 text-[15px] font-medium text-primary underline">
          {action}
        </button>
      )}
      {asking && (
        <div className="mt-2 space-y-2">
          <p className="text-[15px]">{question}</p>
          <div className="flex gap-2">
            <Button variant="danger" disabled={busy} className="h-11 px-4 text-[15px]" onClick={onConfirm}>
              Yes, stop
            </Button>
            <Button variant="outline" className="h-11 px-4 text-[15px]" onClick={() => setAsking(false)}>
              Keep
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}
