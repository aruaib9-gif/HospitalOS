import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { receiveSample } from "@/lib/hospital/lab";
import { REJECTION_REASONS } from "@/lib/hospital/labReference";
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
import SelectField from "@/components/ui/select-field";

export default function ReceiveDialog({ open, onOpenChange, sample }) {
  const [mode, setMode] = useState("accept");
  const [code, setCode] = useState("haemolysed");
  const [note, setNote] = useState("");
  const queryClient = useQueryClient();
  const receive = useAction(receiveSample);

  useEffect(() => {
    if (!open) return;
    setMode("accept");
    setCode("haemolysed");
    setNote("");
  }, [open]);

  const mutation = useMutation({
    mutationFn: () =>
      receive({
        data: {
          sampleId: sample.id,
          action: mode,
          rejectionCode: mode === "reject" ? code : undefined,
          note: note || undefined,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "lab"] });
      toast.success(mode === "accept" ? "Sample accepted" : "Sample rejected — recollect");
      onOpenChange(false);
    },
  });

  if (!sample) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Receive sample {sample.barcode}</DialogTitle>
          <DialogDescription>
            {sample.patient_name} · {sample.mrn} · {sample.container || sample.specimen}
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            mutation.mutate();
          }}
        >
          <div className="flex gap-1 rounded-lg border border-border p-1">
            {[
              { key: "accept", label: "Accept" },
              { key: "reject", label: "Reject" },
            ].map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => setMode(option.key)}
                className={
                  mode === option.key
                    ? "flex-1 rounded-md bg-muted px-2 py-1.5 text-[12px] font-medium text-foreground"
                    : "flex-1 rounded-md px-2 py-1.5 text-[12px] text-muted-foreground"
                }
              >
                {option.label}
              </button>
            ))}
          </div>

          {mode === "reject" && (
            <>
              <Field label="Reason">
                <SelectField
                  className={inputClass}
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                >
                  {REJECTION_REASONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </SelectField>
              </Field>
              <Field label="Note">
                <input
                  className={inputClass}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="What the collector should know"
                />
              </Field>
            </>
          )}

          <ErrorNote error={mutation.error} />

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              variant={mode === "reject" ? "danger" : "primary"}
              disabled={mutation.isPending}
            >
              {mode === "accept" ? "Accept sample" : "Reject sample"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}