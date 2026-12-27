import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { AlertTriangle, UserMinus, UserRoundCheck, X } from "lucide-react";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import { inputClass } from "@/components/ui-kit/Field";
import { roleLabel } from "@/lib/hospital/rbac";
import { formatDateTime } from "@/lib/hospital/format";
import {
  assignRole,
  deactivateStaff,
  reactivateStaff,
  revokeAssignment,
  updateStaff,
} from "@/lib/hospital/team";
import { refreshSetup } from "@/lib/hospital/refresh";
import SelectField from "@/components/ui/select-field";

const STATUS_TONE = { active: "success", invited: "warning", locked: "danger", deactivated: "neutral" };

export default function StaffRow({ member, branches, departments, roles }) {
  const queryClient = useQueryClient();
  const assign = useAction(assignRole);
  const revoke = useAction(revokeAssignment);
  const deactivate = useAction(deactivateStaff);
  const reactivate = useAction(reactivateStaff);
  const [roleKey, setRoleKey] = useState("doctor");
  const [branchId, setBranchId] = useState("");
  const [busy, setBusy] = useState(false);

  const update = useAction(updateStaff);
  const refresh = () => refreshSetup(queryClient);

  async function run(fn, payload, message) {
    setBusy(true);
    try {
      await fn({ data: payload });
      await refresh();
      toast.success(message);
    } catch (error) {
      toast.error(error.message || "That did not work.");
    } finally {
      setBusy(false);
    }
  }

  const licenceExpired =
    member.licence_expiry && new Date(member.licence_expiry).getTime() < Date.now();

  return (
    <li className="space-y-2.5 border-b border-border px-5 py-4 last:border-b-0">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-[13.5px] font-medium text-foreground">
            {member.full_name}
            <StatusPill tone={STATUS_TONE[member.status] || "neutral"}>{member.status}</StatusPill>
            {member.mfa_enrolled_at ? (
              <StatusPill tone="success">mfa</StatusPill>
            ) : (
              <StatusPill tone="warning">no mfa</StatusPill>
            )}
          </p>
          <p className="truncate font-mono text-[10.5px] text-muted-foreground">{member.user_email}</p>
          <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">
            {member.professional_body ? `${member.professional_body} · ` : ""}
            {member.licence_number || "no licence on file"}
            {member.licence_expiry ? ` · expires ${member.licence_expiry}` : ""}
            {member.last_sign_in_at ? ` · last in ${formatDateTime(member.last_sign_in_at)}` : ""}
          </p>
          {licenceExpired && (
            <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[hsl(var(--critical))]">
              <AlertTriangle className="h-3 w-3" strokeWidth={2} />
              Licence expired
            </p>
          )}
        </div>

        {member.is_active ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => run(deactivate, { staff_id: member.id }, "Deactivated. Sessions revoked.")}
          >
            <UserMinus className="h-3.5 w-3.5" strokeWidth={1.75} />
            Deactivate
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => run(reactivate, { staff_id: member.id }, "Reactivated.")}
          >
            <UserRoundCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
            Reactivate
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {member.assignments.length ? (
          member.assignments.map((assignment) => (
            <span
              key={assignment.id}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 py-0.5 pl-2.5 pr-1 text-[10.5px] text-foreground"
            >
              {roleLabel(assignment.role_key)}
              <span className="text-muted-foreground">· {assignment.branch_name}</span>
              <button
                type="button"
                aria-label={`Revoke ${assignment.role_key}`}
                disabled={busy}
                onClick={() => run(revoke, { assignmentId: assignment.id }, "Role revoked.")}
                className="grid h-4 w-4 place-items-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground"
              >
                <X className="h-2.5 w-2.5" strokeWidth={2.5} />
              </button>
            </span>
          ))
        ) : (
          <span className="text-[11px] text-muted-foreground">No role assigned — this account can do nothing.</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <SelectField value={roleKey} onChange={(event) => setRoleKey(event.target.value)} className={`${inputClass} h-8 w-auto py-1`}>
          {roles.map((role) => (
            <option key={role.key} value={role.key}>
              {role.name}
            </option>
          ))}
        </SelectField>
        <SelectField value={branchId} onChange={(event) => setBranchId(event.target.value)} className={`${inputClass} h-8 w-auto py-1`}>
          <option value="">All branches</option>
          {branches.map((branch) => (
            <option key={branch.id} value={branch.id}>
              {branch.name}
            </option>
          ))}
        </SelectField>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => run(assign, { staff_id: member.id, role_key: roleKey, branch_id: branchId }, "Role assigned.")}
        >
          Assign
        </Button>
      </div>

      {departments.length > 0 && (
        <label className="flex items-center gap-2 text-[11.5px] text-muted-foreground">
          Department
          <SelectField
            value={member.department_id}
            disabled={busy}
            onChange={(event) => run(update, { staff_id: member.id, home_unit_id: event.target.value }, "Department saved.")}
            className={`${inputClass} h-8 w-auto py-1`}
          >
            <option value="">Not set</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </SelectField>
        </label>
      )}
    </li>
  );
}