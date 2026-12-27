import { useState } from "react";
import PortalError from "@/components/portal/PortalError";
import TextField from "@/components/portal/TextField";
import Button from "@/components/ui-kit/Button";
import { saveProfile } from "@/lib/portal/portalProfile";
import { LANGUAGES } from "@/lib/portal/portalText";
import { usePortalAction } from "@/lib/portal/usePortal";

const GROUPS = [
  ["Address", [["address_line", "Street"], ["city", "Town or city"], ["state", "State"]]],
  ["Next of kin", [["next_of_kin_name", "Name"], ["next_of_kin_relationship", "Who are they to you?"], ["next_of_kin_phone", "Phone number", "tel"]]],
  ["Emergency contact", [["emergency_contact_name", "Name"], ["emergency_contact_phone", "Phone number", "tel"]]],
];

export default function DetailsForm({ person, details, canEdit }) {
  const [form, setForm] = useState(details);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const save = usePortalAction(saveProfile);
  const changed = JSON.stringify(form) !== JSON.stringify(details);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ patientId: person.id, details: form });
      }}
    >
      <fieldset disabled={!canEdit} className="space-y-6">
        {GROUPS.map(([title, fields]) => (
          <section key={title} className="space-y-3">
            <h2 className="text-[18px] font-semibold">{title}</h2>
            {fields.map(([key, label, type]) => (
              <TextField key={key} label={label} type={type || "text"} value={form[key]} onChange={set(key)} />
            ))}
          </section>
        ))}
        <TextField label="Language you prefer to speak" value={form.preferred_language} onChange={set("preferred_language")} options={[["", "Choose"], ...Object.entries(LANGUAGES)]} />
        <PortalError error={save.error} />
        {canEdit && (
          <Button type="submit" disabled={!changed || save.isPending} className="h-14 w-full text-[17px]">
            {save.isPending ? "Saving..." : save.isSuccess && !changed ? "Saved" : "Save changes"}
          </Button>
        )}
      </fieldset>
    </form>
  );
}
