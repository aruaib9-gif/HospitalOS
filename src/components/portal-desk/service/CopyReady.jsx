import { useState } from "react";
import Button from "@/components/ui-kit/Button";

export default function CopyReady({ preview, busy, onReady }) {
  const [notes, setNotes] = useState(true);
  return (
    <div className="space-y-3 text-[13px]">
      <p>
        The copy holds {preview.visits} visits, {preview.notes} notes, {preview.results} results and {preview.medicines} medicines.
      </p>
      {preview.waiting > 0 && <p className="font-medium">{preview.waiting} results are left out because a doctor has not released them. Ask the doctor to do that first. They join the copy once released.</p>}
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5" checked={notes} onChange={(event) => setNotes(event.target.checked)} />
        Include visit notes. Untick only if they hold private facts about someone else.
      </label>
      <Button disabled={busy} onClick={() => onReady({ step: "ready", include_notes: notes })}>
        Make ready to download
      </Button>
    </div>
  );
}
