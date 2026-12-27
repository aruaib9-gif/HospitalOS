import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import {
  cancelPrescription,
  prescribeDrug,
  signPrescription,
  stopPrescription,
} from "@/lib/hospital/prescribing";
import { useFormulary, usePatientOwed } from "@/lib/hospital/queries";
import { DOSE_UNITS, FREQUENCIES, ROUTES, dosesPerDay } from "@/lib/hospital/formulary";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import ReasonDialog from "@/components/pharmacy/ReasonDialog";
import SafetyAlerts from "@/components/pharmacy/SafetyAlerts";
import TallMan from "@/components/pharmacy/TallMan";
import SelectField from "@/components/ui/select-field";

const EMPTY = {
  medicationCode: "",
  productId: "",
  doseValue: "",
  doseUnit: "mg",
  route: "PO",
  frequency: "BD",
  durationDays: 5,
  quantity: "",
  indication: "",
  instructions: "",
  repeatable: false,
};

const STATUS_TONE = {
  draft: "neutral",
  active: "warning",
  partially_dispensed: "primary",
  dispensed: "success",
  completed: "success",
  stopped: "danger",
  cancelled: "neutral",
  rejected: "danger",
};

export default function PrescriptionPanel({
  encounterId,
  orders = [],
  allergies = [],
  encounter,
  patient,
}) {
  const [form, setForm] = useState(EMPTY);
  const [overrideFor, setOverrideFor] = useState(null);
  const [stopFor, setStopFor] = useState(null);
  const [signFor, setSignFor] = useState(null);
  const [cancelFor, setCancelFor] = useState(null);
  const queryClient = useQueryClient();
  const { data: formulary } = useFormulary();
  const { data: owedData } = usePatientOwed(patient?.id);

  const prescribe = useAction(prescribeDrug);
  const sign = useAction(signPrescription);
  const stop = useAction(stopPrescription);
  const cancel = useAction(cancelPrescription);

  const medications = formulary?.medications || [];
  const products = formulary?.products || [];
  const medication = useMemo(
    () => medications.find((m) => m.code === form.medicationCode) || null,
    [medications, form.medicationCode],
  );
  const brands = products.filter((p) => p.medication_code === form.medicationCode);
  const weightKg = Number(encounter?.vitals?.weight_kg) || null;
  const suggestedMg =
    medication?.dose_mg_per_kg && weightKg
      ? Number((medication.dose_mg_per_kg * weightKg).toFixed(1))
      : null;

  // Quantity follows the dose, frequency and duration for countable forms.
  useEffect(() => {
    if (!medication) return;
    const perDay = Math.max(1, dosesPerDay(form.frequency));
    const dose = Number(form.doseValue) || 0;
    const unitsPerDose = ["tablet", "capsule", "sachet"].includes(form.doseUnit)
      ? dose
      : medication.unit_mg
        ? dose / medication.unit_mg
        : 1;
    const quantity = Math.max(1, Math.ceil(unitsPerDose * perDay * (Number(form.durationDays) || 1)));
    setForm((prev) => (prev.quantity === String(quantity) ? prev : { ...prev, quantity: String(quantity) }));
  }, [medication, form.doseValue, form.doseUnit, form.frequency, form.durationDays]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["hos", "encounter", encounterId] });
    queryClient.invalidateQueries({ queryKey: ["hos", "pharmacy"] });
    queryClient.invalidateQueries({ queryKey: ["hos", "board"] });
    queryClient.invalidateQueries({ queryKey: ["hos", "consult", encounterId] });
  };

  const payload = (extra = {}) => ({
    encounterId,
    medicationCode: form.medicationCode,
    productId: form.productId || undefined,
    doseValue: Number(form.doseValue),
    doseUnit: form.doseUnit,
    route: form.route,
    frequency: form.frequency,
    durationDays: Number(form.durationDays),
    quantity: Number(form.quantity),
    indication: form.indication || undefined,
    instructions: form.instructions || undefined,
    repeatable: form.repeatable,
    ...extra,
  });

  const mutation = useMutation({
    mutationFn: (extra) => prescribe({ data: payload(extra) }),
    onSuccess: (result) => {
      if (result?.requiresOverride) {
        setOverrideFor({ alerts: result.alerts });
        return;
      }
      invalidate();
      setForm(EMPTY);
      setOverrideFor(null);
      toast.success(
        result?.order?.status === "draft"
          ? "Draft saved — sign it before it reaches the pharmacy"
          : "Prescription signed and sent to pharmacy",
      );
    },
  });

  const signMutation = useMutation({
    mutationFn: ({ orderId, overrideReason }) => sign({ data: { orderId, overrideReason } }),
    onSuccess: (result) => {
      if (result?.requiresOverride) {
        setSignFor((prev) => ({ ...prev, alerts: result.alerts, needsOverride: true }));
        return;
      }
      invalidate();
      setSignFor(null);
      toast.success("Prescription signed");
    },
  });

  const stopMutation = useMutation({
    mutationFn: ({ orderId, reason }) => stop({ data: { orderId, reason } }),
    onSuccess: () => {
      invalidate();
      setStopFor(null);
      toast.success("Prescription stopped");
    },
  });

  const cancelMutation = useMutation({
    mutationFn: ({ orderId, reason }) => cancel({ data: { orderId, reason } }),
    onSuccess: () => {
      invalidate();
      setCancelFor(null);
      toast.success("Draft cancelled");
    },
  });

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const applyOrderSet = (code) => {
    const set = formulary?.orderSets?.find((s) => s.code === code);
    if (!set) return;
    setForm((prev) => ({
      ...prev,
      medicationCode: set.drug,
      doseValue: String(set.doseValue),
      doseUnit: set.doseUnit,
      route: set.route,
      frequency: set.frequency,
      durationDays: set.durationDays,
      indication: set.indication,
      productId: "",
    }));
  };

  const favouriteMeds = (formulary?.favourites || [])
    .map((code) => medications.find((m) => m.code === code))
    .filter(Boolean)
    .slice(0, 6);

  return (
    <Panel title="Prescriptions" meta={`${orders.length} · ATC`}>
      <div className="space-y-4 px-5 py-4">
        {allergies.length > 0 && (
          <p className="rounded-lg bg-[hsl(var(--critical))]/[0.07] px-3 py-2 text-[11.5px] text-[hsl(var(--critical))]">
            Allergy alert: {allergies.join(", ")}
          </p>
        )}

        {(owedData?.items || []).length > 0 && (
          <div className="rounded-lg border border-[hsl(var(--warning))]/30 bg-[hsl(var(--warning))]/[0.06] px-3 py-2">
            <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[hsl(var(--warning))]">
              Owed from earlier visits
            </p>
            <ul className="mt-1 space-y-0.5">
              {(owedData?.items || []).map((item) => (
                <li key={item.id} className="text-[11.5px] text-foreground">
                  {item.drug_name} — {item.owed} still owed
                </li>
              ))}
            </ul>
          </div>
        )}

        {favouriteMeds.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">
              Favourites
            </span>
            {favouriteMeds.map((m) => (
              <button
                key={m.code}
                type="button"
                onClick={() => setForm((prev) => ({ ...prev, medicationCode: m.code, productId: "" }))}
                className="rounded-full border border-border px-2 py-0.5 text-[10.5px] text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {m.generic_name}
              </button>
            ))}
          </div>
        )}

        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Formulary medicine (generic)">
              <SelectField className={inputClass} value={form.medicationCode} onChange={set("medicationCode")}>
                <option value="">Select a medicine</option>
                {medications.map((m) => (
                  <option key={m.code} value={m.code}>
                    {m.generic_name} {m.strength} · {m.form}
                  </option>
                ))}
              </SelectField>
            </Field>
            <Field label="Brand (optional)">
              <SelectField
                className={inputClass}
                value={form.productId}
                onChange={set("productId")}
                disabled={!brands.length}
              >
                <option value="">Generic price</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.brand_name}
                  </option>
                ))}
              </SelectField>
            </Field>
          </div>

          {medication && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                ATC {medication.atc_code} · {medication.form}
              </span>
              {medication.is_controlled && <StatusPill tone="danger">controlled</StatusPill>}
              {medication.tall_man && (
                <span className="text-[11px] text-muted-foreground">
                  Look-alike: <TallMan text={medication.tall_man} />
                </span>
              )}
              {suggestedMg && (
                <button
                  type="button"
                  className="rounded-full border border-border px-2 py-0.5 text-[10.5px] text-primary hover:bg-primary/5"
                  onClick={() => setForm((prev) => ({ ...prev, doseValue: String(suggestedMg), doseUnit: "mg" }))}
                >
                  {medication.dose_mg_per_kg} mg/kg × {weightKg} kg = {suggestedMg} mg
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label="Dose">
              <input
                type="number"
                step="0.1"
                className={inputClass}
                value={form.doseValue}
                onChange={set("doseValue")}
                placeholder={suggestedMg ? String(suggestedMg) : "e.g. 500"}
              />
            </Field>
            <Field label="Unit">
              <SelectField className={inputClass} value={form.doseUnit} onChange={set("doseUnit")}>
                {DOSE_UNITS.map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </SelectField>
            </Field>
            <Field label="Route">
              <SelectField className={inputClass} value={form.route} onChange={set("route")}>
                {ROUTES.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </SelectField>
            </Field>
            <Field label="Frequency">
              <SelectField className={inputClass} value={form.frequency} onChange={set("frequency")}>
                {FREQUENCIES.map((f) => (
                  <option key={f.value} value={f.value}>{f.label}</option>
                ))}
              </SelectField>
            </Field>
            <Field label="Duration (days)">
              <input
                type="number"
                min="1"
                className={inputClass}
                value={form.durationDays}
                onChange={set("durationDays")}
              />
            </Field>
            <Field label="Quantity" hint="Follows dose × frequency × days">
              <input type="number" min="1" className={inputClass} value={form.quantity} onChange={set("quantity")} />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Indication">
              <input className={inputClass} value={form.indication} onChange={set("indication")} placeholder="e.g. community-acquired pneumonia" />
            </Field>
            <Field label="Instructions">
              <input className={inputClass} value={form.instructions} onChange={set("instructions")} placeholder="after food" />
            </Field>
          </div>

          {medication && !medication.is_controlled && (
            <label className="flex items-center gap-2 text-[12px]">
              <input type="checkbox" checked={form.repeatable} onChange={(event) => setForm((prev) => ({ ...prev, repeatable: event.target.checked }))} />
              The patient may ask for a repeat in the portal
            </label>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={!form.medicationCode || !Number(form.doseValue) || mutation.isPending}
              onClick={() => mutation.mutate({})}
            >
              {mutation.isPending ? "Checking…" : "Sign & send to pharmacy"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!form.medicationCode || !Number(form.doseValue) || mutation.isPending}
              onClick={() => mutation.mutate({ sign: false })}
            >
              Save draft
            </Button>
            {formulary?.orderSets?.length > 0 && (
              <SelectField
                className="h-8 rounded-lg border border-border bg-card px-2 text-[11.5px] text-muted-foreground"
                value=""
                onChange={(event) => applyOrderSet(event.target.value)}
              >
                <option value="">Order set…</option>
                {formulary.orderSets.map((s) => (
                  <option key={s.code} value={s.code}>{s.label}</option>
                ))}
              </SelectField>
            )}
          </div>

          <ErrorNote error={mutation.error} />
          <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
            {formulary?.interactionSource || "Safety checks run on the server"}
          </p>
        </div>

        {orders.length > 0 && (
          <ul className="divide-y divide-border border-t border-border">
            {orders.map((o) => {
              const owed = Math.max(
                0,
                Number(o.quantity || 0) - Number(o.quantity_dispensed || 0),
              );
              return (
                <li key={o.id} className="py-2.5">
                  <div className="flex flex-wrap items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-medium text-foreground">{o.drug_name}</p>
                      <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                        {o.dose} {o.route} {o.frequency} · {o.duration_days}d · qty {o.quantity}
                        {o.indication ? ` · ${o.indication}` : ""}
                      </p>
                      {owed > 0 && o.status !== "draft" && (
                        <p className="mt-1 text-[11px] text-[hsl(var(--warning))]">
                          {owed} still owed to the patient
                        </p>
                      )}
                      {(o.overrides || []).length > 0 && (
                        <p className="mt-1 text-[10.5px] text-muted-foreground">
                          Override: {o.overrides[o.overrides.length - 1].reason}
                        </p>
                      )}
                      {["queried", "rejected"].includes(o.review_status) && (
                        <p className="mt-1 text-[10.5px] text-[hsl(var(--warning))]">
                          Pharmacy {o.review_status}: {o.review_note}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <StatusPill tone={STATUS_TONE[o.status] || "neutral"}>
                        {o.status.replace(/_/g, " ")}
                      </StatusPill>
                      {o.status === "draft" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSignFor({ orderId: o.id });
                            signMutation.mutate({ orderId: o.id });
                          }}
                          disabled={signMutation.isPending}
                        >
                          Sign
                        </Button>
                      )}
                      {["active", "partially_dispensed", "prescribed"].includes(o.status) && (
                        <Button size="sm" variant="ghost" onClick={() => setStopFor({ orderId: o.id })}>
                          Stop
                        </Button>
                      )}
                      {o.status === "draft" && (
                        <Button size="sm" variant="ghost" onClick={() => setCancelFor({ orderId: o.id })}>
                          Cancel
                        </Button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <ReasonDialog
        open={!!overrideFor}
        onOpenChange={(open) => !open && setOverrideFor(null)}
        title="Override required"
        description="This prescription raised a warning that needs a documented reason."
        label="Clinical reason for overriding"
        placeholder="e.g. no alternative tolerated; benefit outweighs risk"
        confirmLabel="Record reason & sign"
        tone="danger"
        busy={mutation.isPending}
        error={mutation.error}
        onConfirm={(reason) => mutation.mutate({ overrideReason: reason })}
      >
        <SafetyAlerts alerts={overrideFor?.alerts || []} dense />
      </ReasonDialog>

      <ReasonDialog
        open={!!signFor && !!signFor.needsOverride}
        onOpenChange={(open) => !open && setSignFor(null)}
        title="Override required to sign"
        description="A warning on this prescription needs a documented reason."
        label="Clinical reason for overriding"
        confirmLabel="Record reason & sign"
        tone="danger"
        busy={signMutation.isPending}
        error={signMutation.error}
        onConfirm={(reason) =>
          signMutation.mutate({ orderId: signFor.orderId, overrideReason: reason })
        }
      >
        <SafetyAlerts alerts={signFor?.alerts || []} dense />
      </ReasonDialog>

      <ReasonDialog
        open={!!cancelFor}
        onOpenChange={(open) => !open && setCancelFor(null)}
        title="Cancel this draft"
        description="Nothing has been dispensed or charged. The draft stays in the record as cancelled."
        label="Reason for cancelling"
        confirmLabel="Cancel draft"
        tone="danger"
        busy={cancelMutation.isPending}
        error={cancelMutation.error}
        onConfirm={(reason) => cancelMutation.mutate({ orderId: cancelFor.orderId, reason })}
      />

      <ReasonDialog
        open={!!stopFor}
        onOpenChange={(open) => !open && setStopFor(null)}
        title="Stop this prescription"
        description="The prescription stays in the record; its remaining doses are cancelled."
        label="Reason for stopping"
        confirmLabel="Stop prescription"
        tone="danger"
        busy={stopMutation.isPending}
        error={stopMutation.error}
        onConfirm={(reason) => stopMutation.mutate({ orderId: stopFor.orderId, reason })}
      />
    </Panel>
  );
}