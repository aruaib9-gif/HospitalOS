import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";

// One reason-capture dialog for every action that must leave a written trace:
// stopping a prescription, querying or rejecting one, overriding an alert.
export default function ReasonDialog({
  open,
  onOpenChange,
  title,
  description,
  label = "Reason",
  placeholder,
  confirmLabel = "Confirm",
  minLength = 5,
  tone = "primary",
  busy = false,
  error,
  onConfirm,
  children,
}) {
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  const valid = reason.trim().length >= minLength;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[460px]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid && !busy) onConfirm(reason.trim());
          }}
        >
          <Field label={label} hint={`At least ${minLength} characters. Stored in the audit trail.`}>
            <textarea
              className={inputClass}
              rows={3}
              value={reason}
              placeholder={placeholder}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          {children}
          <ErrorNote error={error} />
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" variant={tone} disabled={!valid || busy}>
              {busy ? "Saving…" : confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}