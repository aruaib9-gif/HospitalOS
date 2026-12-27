import { useState } from "react";
import TeamForm, { NEW_TEAM } from "@/components/portal-desk/service/TeamForm";
import Button from "@/components/ui-kit/Button";
import Panel from "@/components/ui-kit/Panel";
import { days } from "@/lib/portal/serviceCore";

export default function TeamsPanel({ teams, staff }) {
  const [editing, setEditing] = useState("");
  const done = () => setEditing("");
  const names = Object.fromEntries(staff.map((s) => [s.id, s.name]));
  return (
    <Panel
      title="Teams patients can write to"
      action={
        <Button size="sm" onClick={() => setEditing("new")}>
          New team
        </Button>
      }
    >
      {editing === "new" && <TeamForm team={NEW_TEAM} staff={staff} onDone={done} />}
      {!teams.length && editing !== "new" && <p className="px-5 py-4 text-[13px] text-muted-foreground">Patients cannot send messages until there is a team.</p>}
      <ul className="divide-y divide-border">
        {teams.map((t) =>
          editing === t.id ? (
            <li key={t.id}>
              <TeamForm team={t} staff={staff} onDone={done} />
            </li>
          ) : (
            <li key={t.id} className="flex items-center justify-between gap-4 px-5 py-3.5 text-[13px]">
              <span>
                <span className="font-medium">{t.name}</span>
                {!t.is_active && <span className="text-muted-foreground">, closed to patients</span>}
                <span className="block text-[12px] text-muted-foreground">
                  Replies within {days(t.reply_days)}. Led by {names[t.lead_id] || "someone who has left"}. {t.member_ids.length} in the team
                </span>
              </span>
              <Button variant="outline" size="sm" onClick={() => setEditing(t.id)}>
                Edit
              </Button>
            </li>
          ),
        )}
      </ul>
    </Panel>
  );
}
