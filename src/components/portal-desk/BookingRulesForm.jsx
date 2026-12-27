import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import CheckGroup from "@/components/flow/CheckGroup";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import Panel from "@/components/ui-kit/Panel";
import { saveBookingRules } from "@/lib/portal/portalReview";
import { usePortalAction } from "@/lib/portal/usePortal";
import SelectField from "@/components/ui/select-field";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const NUMBERS = [
  ["days_ahead", "Days ahead patients may book", 1, 90],
  ["notice_hours", "Shortest notice (hours)", 0, 168],
  ["cancel_hours", "Free changes until (hours before)", 0, 168],
  ["checkin_minutes", "Check-in opens (minutes before)", 10, 240],
  ["hold_minutes", "Unpaid booking held (minutes)", 10, 1440],
  ["offer_minutes", "Waitlist offer held (minutes)", 10, 240],
];
const KEYS = ["online", "payment_rule", "cancel_policy", "directions", ...NUMBERS.map(([key]) => key)];

export default function BookingRulesForm({ rules, sessions }) {
  const [form, setForm] = useState(() => ({ ...Object.fromEntries(KEYS.map((key) => [key, rules[key]])), naira: rules.deposit_kobo / 100, session_ids: sessions.filter((s) => s.online).map((s) => s.id) }));
  const set = (key) => (value) => setForm((prev) => ({ ...prev, [key]: value }));
  const number = (key) => (event) => set(key)(event.target.value === "" ? "" : Number(event.target.value));
  const save = usePortalAction(saveBookingRules, () => toast.success("Booking rules saved"));

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        const { naira, ...rest } = form;
        save.mutate({ ...rest, deposit_kobo: Math.round(Number(naira || 0) * 100) });
      }}
    >
      <Panel title="Online booking" bodyClassName="space-y-5 p-5">
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={form.online} onChange={(e) => set("online")(e.target.checked)} />
          Patients may book, move and cancel appointments online
        </label>
        {sessions.length > 0 ? (
          <CheckGroup
            legend="Sessions patients can book"
            hint="Only ticked sessions are shown. Reception can always book all of them."
            options={sessions.map((s) => ({ id: s.id, name: `${WEEKDAYS[s.weekday]} ${s.start} to ${s.end}, ${s.clinic}, ${s.clinician}` }))}
            value={form.session_ids}
            onChange={set("session_ids")}
          />
        ) : (
          <p className="text-[13px] text-muted-foreground">
            No sessions yet. Add them under{" "}
            <Link href="/admin/clinics" className="font-medium text-primary underline">
              Clinics
            </Link>
            .
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {NUMBERS.map(([key, label, min, max]) => (
            <Field key={key} label={label}>
              <input type="number" required min={min} max={max} className={inputClass} value={form[key]} onChange={number(key)} />
            </Field>
          ))}
        </div>
      </Panel>
      <Panel title="Payment and policy" bodyClassName="space-y-4 p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="At booking">
            <SelectField className={inputClass} value={form.payment_rule} onChange={(e) => set("payment_rule")(e.target.value)}>
              <option value="none">Nothing needed</option>
              <option value="deposit">Deposit needed</option>
              <option value="hmo_check">HMO details must be on record</option>
            </SelectField>
          </Field>
          {form.payment_rule === "deposit" && (
            <Field label="Deposit (naira)" hint="Not asked of HMO, NHIA or company patients">
              <input type="number" required min={1} max={1000000} className={inputClass} value={form.naira} onChange={number("naira")} />
            </Field>
          )}
        </div>
        {form.payment_rule === "deposit" && <p className="text-[13px] text-muted-foreground">Patients cannot pay in the portal yet. A booking confirms by itself when the cashier records the deposit on the patient&apos;s account.</p>}
        <Field label="Late cancellation policy" hint="Shown before a patient books and before they cancel late">
          <textarea rows={3} maxLength={600} className={inputClass} value={form.cancel_policy} onChange={(e) => set("cancel_policy")(e.target.value)} />
        </Field>
        <Field label="How to find us" hint="Gate, building, landmark">
          <textarea rows={2} maxLength={400} className={inputClass} value={form.directions} onChange={(e) => set("directions")(e.target.value)} />
        </Field>
      </Panel>
      <ErrorNote error={save.error} />
      <Button type="submit" disabled={save.isPending}>
        Save booking rules
      </Button>
    </form>
  );
}
