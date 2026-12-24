import { useState } from "react";
import { useAction } from "@/lib/rpc";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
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
import { updateTenantSetup } from "@/lib/hospital/platform";

export default function FacilitySetupDialog({ tenant, open, onOpenChange }) {
  const queryClient = useQueryClient();
  const save = useAction(updateTenantSetup);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(null);

  const value = form || {
    require_mfa: tenant?.require_mfa !== false,
    idle_timeout_minutes: String(tenant?.idle_timeout_minutes ?? 15),
    mrn_prefix: tenant?.mrn_prefix || "",
    contact_name: tenant?.contact_name || "",
    contact_email: tenant?.contact_email || "",
    notes: tenant?.notes || "",
  };
  const set = (patch) => setForm({ ...value, ...patch });

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await save({
        data: {
          tenantId: tenant.id,
          require_mfa: value.require_mfa,
          idle_timeout_minutes: Number(value.idle_timeout_minutes),
          mrn_prefix: value.mrn_prefix,
          contact_name: value.contact_name,
          contact_email: value.contact_email,
          notes: value.notes,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["hos", "platform"] });
      toast.success("Facility setup saved.");
      setForm(null);
      onOpenChange(false);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-[520px] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Facility setup</DialogTitle>
          <DialogDescription>
            {tenant?.name} — these are the facility-level controls the platform operator owns. Staff,
            branches and tariffs stay with the facility's own administrators.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="MRN prefix" hint="Applies to new numbers only">
              <input
                className={inputClass}
                value={value.mrn_prefix}
                maxLength={8}
                onChange={(e) => set({ mrn_prefix: e.target.value.toUpperCase() })}
              />
            </Field>
            <Field label="Idle timeout (minutes)">
              <input
                className={inputClass}
                type="number"
                min={5}
                max={120}
                value={value.idle_timeout_minutes}
                onChange={(e) => set({ idle_timeout_minutes: e.target.value })}
              />
            </Field>
          </div>

          <label className="flex items-start gap-2.5 rounded-lg border border-border bg-card px-3 py-2.5">
            <input
              type="checkbox"
              checked={value.require_mfa}
              onChange={(e) => set({ require_mfa: e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
            />
            <span>
              <span className="block text-[12.5px] font-medium text-foreground">
                Require MFA for clinical access
              </span>
              <span className="mt-0.5 block text-[11px] leading-relaxed text-muted-foreground">
                Recommended for every facility that holds patient records.
              </span>
            </span>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Contact name">
              <input
                className={inputClass}
                value={value.contact_name}
                onChange={(e) => set({ contact_name: e.target.value })}
              />
            </Field>
            <Field label="Contact email">
              <input
                className={inputClass}
                type="email"
                value={value.contact_email}
                onChange={(e) => set({ contact_email: e.target.value })}
              />
            </Field>
          </div>

          <Field label="Internal notes" hint="Operator-only; never shown to the facility">
            <textarea
              className={inputClass}
              rows={2}
              value={value.notes}
              onChange={(e) => set({ notes: e.target.value })}
            />
          </Field>

          {error && <ErrorNote error={error} />}

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save setup"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}