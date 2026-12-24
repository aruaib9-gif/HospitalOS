import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { createPatient } from "@/lib/hospital/patients";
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

const EMPTY = {
  given_name: "",
  family_name: "",
  sex: "female",
  birth_date: "",
  phone: "",
  address_line: "",
  city: "",
  state: "Lagos",
  blood_group: "",
  allergies: "",
  next_of_kin_name: "",
  next_of_kin_phone: "",
  payer_type: "self_pay",
  hmo_name: "",
  hmo_member_number: "",
  restricted: false,
  restriction_reason: "",
};

export default function RegisterPatientDialog({ trigger }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const router = useRouter();
  const queryClient = useQueryClient();
  const create = useAction(createPatient);

  const mutation = useMutation({
    mutationFn: (payload) => create({ data: payload }),
    onSuccess: (patient) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "patients"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "board"] });
      toast.success(`Registered ${patient.mrn}`);
      setOpen(false);
      setForm(EMPTY);
      router.push(`/patients/${patient.id}`);
    },
  });

  const set = (key) => (event) => {
    const value = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const submit = (event) => {
    event.preventDefault();
    const payload = {
      ...form,
      allergies: form.allergies
        .split(",")
        .map((a) => a.trim())
        .filter(Boolean),
      restriction_reason: form.restricted ? form.restriction_reason : "",
    };
    mutation.mutate(payload);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-[640px] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-heading text-[19px] tracking-[-0.02em]">
            Register patient
          </DialogTitle>
          <DialogDescription className="text-[12px] text-muted-foreground">
            A medical record number is issued automatically from this facility's sequence.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Given name">
              <input required className={inputClass} value={form.given_name} onChange={set("given_name")} />
            </Field>
            <Field label="Family name">
              <input required className={inputClass} value={form.family_name} onChange={set("family_name")} />
            </Field>
            <Field label="Sex">
              <SelectField className={inputClass} value={form.sex} onChange={set("sex")}>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
                <option value="unknown">Unknown</option>
              </SelectField>
            </Field>
            <Field label="Date of birth">
              <input type="date" className={inputClass} value={form.birth_date} onChange={set("birth_date")} />
            </Field>
            <Field label="Phone">
              <input className={inputClass} value={form.phone} onChange={set("phone")} inputMode="tel" />
            </Field>
            <Field label="Blood group">
              <SelectField className={inputClass} value={form.blood_group} onChange={set("blood_group")}>
                <option value="">Unknown</option>
                {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </SelectField>
            </Field>
            <Field label="City" className="sm:col-span-1">
              <input className={inputClass} value={form.city} onChange={set("city")} />
            </Field>
            <Field label="State">
              <input className={inputClass} value={form.state} onChange={set("state")} />
            </Field>
          </div>

          <Field label="Address">
            <input className={inputClass} value={form.address_line} onChange={set("address_line")} />
          </Field>

          <Field label="Allergies" hint="Comma separated, or leave blank if none known.">
            <input className={inputClass} value={form.allergies} onChange={set("allergies")} />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Payer">
              <SelectField className={inputClass} value={form.payer_type} onChange={set("payer_type")}>
                <option value="self_pay">Self pay</option>
                <option value="hmo">HMO</option>
                <option value="corporate">Corporate</option>
                <option value="nhia">NHIA</option>
              </SelectField>
            </Field>
            <Field label="HMO name">
              <input
                className={inputClass}
                value={form.hmo_name}
                onChange={set("hmo_name")}
                disabled={form.payer_type !== "hmo"}
              />
            </Field>
            <Field label="HMO member number">
              <input
                className={inputClass}
                value={form.hmo_member_number}
                onChange={set("hmo_member_number")}
                disabled={form.payer_type !== "hmo"}
              />
            </Field>
            <Field label="Next of kin">
              <input className={inputClass} value={form.next_of_kin_name} onChange={set("next_of_kin_name")} />
            </Field>
            <Field label="Next of kin phone">
              <input className={inputClass} value={form.next_of_kin_phone} onChange={set("next_of_kin_phone")} inputMode="tel" />
            </Field>
          </div>

          <div className="rounded-lg border border-border bg-muted/40 p-3">
            <label className="flex items-start gap-2.5">
              <input
                type="checkbox"
                checked={form.restricted}
                onChange={set("restricted")}
                className="mt-0.5 h-3.5 w-3.5 accent-[hsl(var(--primary))]"
              />
              <span className="text-[12px] leading-relaxed text-muted-foreground">
                <span className="text-foreground">Restricted record.</span> Only staff with a
                time-limited break-glass grant can open this chart, and the privacy officer is
                alerted each time.
              </span>
            </label>
            {form.restricted && (
              <Field label="Restriction reason" className="mt-3">
                <input
                  className={inputClass}
                  value={form.restriction_reason}
                  onChange={set("restriction_reason")}
                  placeholder="e.g. staff member's own record"
                />
              </Field>
            )}
          </div>

          <ErrorNote error={mutation.error} />

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? "Registering…" : "Register patient"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}