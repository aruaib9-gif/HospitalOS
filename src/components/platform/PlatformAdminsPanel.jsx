import { useState } from "react";
import { useAction } from "@/lib/rpc";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import { invitePlatformAdmin } from "@/lib/hospital/platformAdmins";
import { usePlatformAdmins } from "@/lib/hospital/queries";

const EMPTY = { full_name: "", email: "" };

export default function PlatformAdminsPanel() {
  const queryClient = useQueryClient();
  const { data: admins = [], isLoading, error } = usePlatformAdmins();
  const invite = useAction(invitePlatformAdmin);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [inviteError, setInviteError] = useState(null);

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setInviteError(null);
    try {
      await invite({ data: form });
      await queryClient.invalidateQueries({ queryKey: ["hos", "platform", "admins"] });
      setForm(EMPTY);
      toast.success("Platform admin invited. They claim the role on first sign-in.");
    } catch (e) {
      setInviteError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Platform admins" meta={`${admins.length || 0}`} bodyClassName="p-5 space-y-4">
      <p className="text-[11.5px] leading-relaxed text-muted-foreground">
        A second operator account is the only way back in if the first is lost. Facility staff
        can never be granted this role.
      </p>

      {isLoading ? (
        <p className="text-[12px] text-muted-foreground">Loading admins…</p>
      ) : error ? (
        <ErrorNote error={error} />
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {admins.map((admin) => (
            <li key={admin.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12.5px] font-medium text-foreground">{admin.full_name}</p>
                <p className="truncate font-mono text-[10.5px] text-muted-foreground">
                  {admin.user_email}
                </p>
              </div>
              <StatusPill tone={admin.claimed ? "success" : "warning"}>
                {admin.claimed ? "Active" : "Invited"}
              </StatusPill>
            </li>
          ))}
          {!admins.length && (
            <li className="px-3 py-3 text-[12px] text-muted-foreground">No platform admins found.</li>
          )}
        </ul>
      )}

      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Full name">
            <input className={inputClass} value={form.full_name} onChange={set("full_name")} required />
          </Field>
          <Field label="Work email">
            <input
              type="email"
              className={inputClass}
              value={form.email}
              onChange={set("email")}
              required
            />
          </Field>
        </div>
        {inviteError && <ErrorNote error={inviteError} />}
        <Button type="submit" disabled={busy}>
          {busy ? "Inviting…" : "Invite platform admin"}
        </Button>
      </form>
    </Panel>
  );
}