import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { createEncounter } from "@/lib/hospital/encounters";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import SelectField from "@/components/ui/select-field";

export default function StartEncounterDialog({ patientId, trigger }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState("opd");
  const [triage, setTriage] = useState("routine");
  const [complaint, setComplaint] = useState("");
  const router = useRouter();
  const queryClient = useQueryClient();
  const create = useAction(createEncounter);

  const mutation = useMutation({
    mutationFn: () =>
      create({ data: { patientId, type, triage, chief_complaint: complaint } }),
    onSuccess: (encounter) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "board"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "patient", patientId] });
      toast.success("Encounter opened");
      setOpen(false);
      router.push(`/encounters/${encounter.id}`);
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="font-heading text-[19px] tracking-[-0.02em]">
            Start encounter
          </DialogTitle>
          <DialogDescription className="text-[12px] text-muted-foreground">
            You are recorded as the treating clinician for this encounter.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            mutation.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Encounter type">
              <SelectField className={inputClass} value={type} onChange={(e) => setType(e.target.value)}>
                <option value="opd">Outpatient</option>
                <option value="follow_up">Follow-up</option>
                <option value="emergency">Emergency</option>
                <option value="anc">Antenatal</option>
              </SelectField>
            </Field>
            <Field label="Triage">
              <SelectField className={inputClass} value={triage} onChange={(e) => setTriage(e.target.value)}>
                <option value="routine">Routine</option>
                <option value="urgent">Urgent</option>
                <option value="emergency">Emergency</option>
              </SelectField>
            </Field>
          </div>
          <Field label="Presenting complaint">
            <textarea
              rows={3}
              className={inputClass}
              value={complaint}
              onChange={(event) => setComplaint(event.target.value)}
              placeholder="e.g. fever and dysuria for 3 days"
            />
          </Field>
          <ErrorNote error={mutation.error} />
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? "Opening…" : "Open encounter"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}