import { useState } from "react";
import { toast } from "sonner";
import CheckGroup from "@/components/flow/CheckGroup";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import { deleteMessageTeam, saveMessageTeam } from "@/lib/portal/serviceRules";
import { usePortalAction } from "@/lib/portal/usePortal";
import SelectField from "@/components/ui/select-field";

export const NEW_TEAM = { id: "", name: "", reply_days: 2, member_ids: [], lead_id: "", confidential: false, is_active: true };

export default function TeamForm({ team, staff, onDone }) {
  const [form, setForm] = useState(team);
  const set = (key) => (value) => setForm((prev) => ({ ...prev, [key]: value }));
  const save = usePortalAction(saveMessageTeam, () => {
    toast.success("Team saved");
    onDone();
  });
  const remove = usePortalAction(deleteMessageTeam, () => {
    toast.success("Team deleted");
    onDone();
  });
  return (
    <form
      className="space-y-4 px-5 py-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ ...form, reply_days: Number(form.reply_days) });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Team name">
          <input required minLength={3} maxLength={80} placeholder="General OPD" className={inputClass} value={form.name} onChange={(event) => set("name")(event.target.value)} />
        </Field>
        <Field label="Team lead" hint="Told when a reply is late">
          <SelectField required className={inputClass} value={form.lead_id} onChange={(event) => set("lead_id")(event.target.value)}>
            <option value="">Choose one</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SelectField>
        </Field>
        <Field label="Reply within (working days)">
          <input type="number" required min={1} max={10} className={inputClass} value={form.reply_days} onChange={(event) => set("reply_days")(event.target.value)} />
        </Field>
      </div>
      <CheckGroup legend="Members" hint="Everyone here reads and answers this team's messages." options={staff} value={form.member_ids} onChange={set("member_ids")} />
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" checked={form.confidential} onChange={(event) => set("confidential")(event.target.checked)} />
        Private service: parents of teenagers do not see this team
      </label>
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" checked={form.is_active} onChange={(event) => set("is_active")(event.target.checked)} />
        Open to patients
      </label>
      <ErrorNote error={save.error || remove.error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>
          Save team
        </Button>
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        {team.id && (
          <Button variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate({ id: team.id })}>
            Delete team
          </Button>
        )}
      </div>
    </form>
  );
}
