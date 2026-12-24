import { useState } from "react";
import { useAction } from "@/lib/rpc";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Building2 } from "lucide-react";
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
import { createTenant } from "@/lib/hospital/platform";
import SelectField from "@/components/ui/select-field";

const TYPES = [
  { value: "private_hospital", label: "Private hospital" },
  { value: "independent_clinic", label: "Independent clinic" },
  { value: "public_hospital", label: "Public hospital" },
  { value: "corporate_health_centre", label: "Corporate health centre" },
];

export default function NewTenantDialog({ open, onOpenChange }) {
  const queryClient = useQueryClient();
  const create = useAction(createTenant);
  const [form, setForm] = useState({
    name: "",
    facility_type: "private_hospital",
    state: "",
    address: "",
    phone: "",
    admin_name: "",
    admin_email: "",
    mrn_prefix: "",
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await create({ data: form });
      await queryClient.invalidateQueries({ queryKey: ["hos", "platform"] });
      toast.success("Facility registered and the first admin invited.");
      onOpenChange(false);
      setForm({ ...form, name: "", admin_name: "", admin_email: "" });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[540px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-primary" strokeWidth={1.75} />
            Register a facility
          </DialogTitle>
          <DialogDescription>
            The facility starts pending. Approving it activates clinical access for its staff.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-3">
          <ErrorNote error={error} />

          <Field label="Facility name">
            <input className={inputClass} value={form.name} onChange={set("name")} required minLength={2} />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Facility type">
              <SelectField className={inputClass} value={form.facility_type} onChange={set("facility_type")}>
                {TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </SelectField>
            </Field>
            <Field label="State">
              <input className={inputClass} value={form.state} onChange={set("state")} />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Address">
              <input className={inputClass} value={form.address} onChange={set("address")} />
            </Field>
            <Field label="Phone">
              <input className={inputClass} value={form.phone} onChange={set("phone")} />
            </Field>
          </div>

          <div className="rounded-lg border border-border bg-muted/40 p-3">
            <p className="mb-2 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              First hospital admin
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Full name">
                <input className={inputClass} value={form.admin_name} onChange={set("admin_name")} required />
              </Field>
              <Field label="Work email">
                <input
                  type="email"
                  className={inputClass}
                  value={form.admin_email}
                  onChange={set("admin_email")}
                  required
                />
              </Field>
            </div>
          </div>

          <Field label="MRN prefix" hint="Left blank, it is taken from the facility name.">
            <input className={inputClass} value={form.mrn_prefix} onChange={set("mrn_prefix")} maxLength={8} />
          </Field>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Registering..." : "Register facility"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}