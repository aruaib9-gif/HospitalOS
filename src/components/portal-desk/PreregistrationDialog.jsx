import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { declinePreregistration, findDuplicates, verifyPreregistration } from "@/lib/portal/portalStaff";
import { usePortalAction } from "@/lib/portal/usePortal";
import SelectField from "@/components/ui/select-field";

// Duplicates come first: a new record is only opened when none of them match.
export default function PreregistrationDialog({ item, onClose }) {
  const search = useAction(findDuplicates);
  const matches = useQuery({ queryKey: ["portal", "duplicates", item.id], queryFn: () => search({ data: { linkId: item.id } }), retry: false });
  const [choice, setChoice] = useState("");
  const [identity, setIdentity] = useState("");
  const [reason, setReason] = useState("");
  const verify = usePortalAction(verifyPreregistration, () => {
    toast.success("Record opened to the patient");
    onClose();
  });
  const decline = usePortalAction(declinePreregistration, onClose);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {item.given_name} {item.family_name}
          </DialogTitle>
          <DialogDescription>
            Born {item.birth_date}, {item.sex}, {item.phone}. Check these against their ID.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            verify.mutate({ linkId: item.id, patientId: choice === "new" ? undefined : choice, identity });
          }}
        >
          <fieldset className="space-y-2 text-[13px]">
            <legend className="font-medium">Is this someone you already have?</legend>
            {matches.isLoading && <div className="h-16 animate-pulse rounded-lg bg-muted" />}
            {(matches.data?.items || []).map((p) => (
              <label key={p.id} className="flex items-start gap-2">
                <input type="radio" name="match" required className="mt-0.5" checked={choice === p.id} onChange={() => setChoice(p.id)} />
                <span>
                  {p.name}, {p.mrn}
                  <span className="block text-muted-foreground">
                    Born {p.birth_date || "unknown"}, {p.phone || "no phone"}
                  </span>
                </span>
              </label>
            ))}
            {matches.data && (
              <label className="flex items-center gap-2">
                <input type="radio" name="match" required checked={choice === "new"} onChange={() => setChoice("new")} />
                No, open a new record
              </label>
            )}
          </fieldset>
          <Field label="How did you check who they are?">
            <SelectField required className={inputClass} value={identity} onChange={(e) => setIdentity(e.target.value)}>
              <option value="">Choose</option>
              <option value="photo_id">I saw their photo ID</option>
              <option value="known_patient">I know them, and checked two details</option>
            </SelectField>
          </Field>
          <ErrorNote error={matches.error || verify.error || decline.error} />
          <Button type="submit" disabled={!matches.data || verify.isPending}>
            Verify and open the portal
          </Button>
        </form>
        <div className="flex items-end gap-2 border-t border-border pt-4">
          <Field label="Or decline, with a reason" className="flex-1">
            <input className={inputClass} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Button variant="outline" disabled={reason.trim().length < 5 || decline.isPending} onClick={() => decline.mutate({ linkId: item.id, reason })}>
            Decline
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
