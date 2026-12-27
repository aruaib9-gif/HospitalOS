import { useState } from "react";
import CodeCard from "@/components/portal/CodeCard";
import PortalError from "@/components/portal/PortalError";
import Button from "@/components/ui-kit/Button";
import { SCOPES } from "@/lib/portal/portalCore";
import { shareAccess } from "@/lib/portal/portalPatient";
import { usePortalAction } from "@/lib/portal/usePortal";
import SelectField from "@/components/ui/select-field";

const field = "mt-1 block h-12 w-full rounded-lg border border-input bg-card px-3 text-[16px]";
const inSixMonths = () => new Date(Date.now() + 182 * 86_400_000).toISOString().slice(0, 10);

export default function ShareForm({ records }) {
  const [form, setForm] = useState({ patientId: records[0].id, name: "", scope: "appointments", validTo: inSixMonths() });
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const share = usePortalAction(shareAccess);

  if (share.data) return <CodeCard result={share.data} note="Give it only to this person. They need your date of birth and their own account." />;
  return (
    <form
      className="space-y-4 rounded-xl border border-border bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault();
        share.mutate(form);
      }}
    >
      {records.length > 1 && (
        <label className="block text-[15px]">
          Which record?
          <SelectField className={field} value={form.patientId} onChange={set("patientId")}>
            {records.map((r) => (
              <option key={r.id} value={r.id}>
                {r.facility}
              </option>
            ))}
          </SelectField>
        </label>
      )}
      <label className="block text-[15px]">
        Their name
        <input className={field} required minLength={2} maxLength={80} value={form.name} onChange={set("name")} />
      </label>
      <label className="block text-[15px]">
        What can they see?
        <SelectField className={field} value={form.scope} onChange={set("scope")}>
          {Object.entries(SCOPES).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </SelectField>
      </label>
      <label className="block text-[15px]">
        Until
        <input type="date" className={field} required value={form.validTo} onChange={set("validTo")} />
      </label>
      <PortalError error={share.error} />
      <Button type="submit" disabled={share.isPending} className="h-12 w-full text-[16px]">
        Get a code for them
      </Button>
    </form>
  );
}
