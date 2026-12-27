import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { refreshSetup } from "@/lib/hospital/refresh";
import { decideLeave, requestLeave } from "@/lib/hospital/requests";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import SelectField from "@/components/ui/select-field";

const TONE = { requested: "warning", approved: "success", declined: "danger", cancelled: "neutral" };

export default function LeavePanel({ rows = [], canApprove, myStaffId }) {
  const queryClient = useQueryClient();
  const submit = useAction(requestLeave);
  const decide = useAction(decideLeave);
  const [form, setForm] = useState({ leaveType: "annual", startDate: "", endDate: "", reason: "" });
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["hos", "workforce"] });

  const create = useMutation({
    mutationFn: () =>
      submit({
        data: {
          leaveType: form.leaveType,
          startDate: form.startDate,
          endDate: form.endDate || form.startDate,
          reason: form.reason || undefined,
        },
      }),
    onSuccess: () => {
      refresh();
      toast.success("Leave requested. Your manager decides it here.");
      setForm({ leaveType: "annual", startDate: "", endDate: "", reason: "" });
    },
  });

  const decision = useMutation({
    mutationFn: (payload) => decide({ data: payload }),
    onSuccess: (result) => {
      refreshSetup(queryClient);
      const follow = [
        result.to_move && `${result.to_move} booked patient(s) are now on Reception's list to move`,
        result.shifts && `${result.shifts} rostered shift(s) need cover`,
      ].filter(Boolean);
      if (follow.length) toast.warning(`Leave approved. ${follow.join(", and ")}.`);
      else toast.success("Leave updated");
    },
  });

  return (
    <div className="space-y-4">
      <div className="space-y-3 border-b border-border p-4">
        <p className="font-heading text-[12.5px] font-semibold">Request leave</p>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Type">
            <SelectField className={inputClass} value={form.leaveType} onChange={(e) => set("leaveType", e.target.value)}>
              <option value="annual">Annual</option>
              <option value="sick">Sick</option>
              <option value="maternity">Maternity</option>
              <option value="study">Study</option>
              <option value="compassionate">Compassionate</option>
              <option value="other">Other</option>
            </SelectField>
          </Field>
          <Field label="From">
            <input type="date" className={inputClass} value={form.startDate} onChange={(e) => set("startDate", e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="To">
            <input type="date" className={inputClass} value={form.endDate} onChange={(e) => set("endDate", e.target.value)} />
          </Field>
          <Field label="Note">
            <input className={inputClass} value={form.reason} onChange={(e) => set("reason", e.target.value)} maxLength={400} />
          </Field>
        </div>
        <ErrorNote error={create.error || decision.error} />
        <Button onClick={() => create.mutate()} disabled={create.isPending || !form.startDate}>
          {create.isPending ? "Sending…" : "Request leave"}
        </Button>
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Approved leave blocks rostering and new clinic bookings for those dates. Your reason is visible only to the approver.
        </p>
      </div>

      <ul className="divide-y divide-border">
        {rows.length === 0 && (
          <li className="px-4 py-6 text-center text-[12px] text-muted-foreground">No leave requests.</li>
        )}
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
            <span className="text-[12px] font-medium">{row.staff_name}</span>
            <span className="text-[11.5px] capitalize text-muted-foreground">{row.leave_type}</span>
            <span className="font-mono text-[11px] text-muted-foreground">
              {row.start_date} → {row.end_date} ({row.days}d)
            </span>
            <StatusPill tone={TONE[row.status] || "neutral"}>{row.status}</StatusPill>
            {row.reason && <span className="text-[11px] text-muted-foreground">“{row.reason}”</span>}
            <div className="ml-auto flex gap-1">
              {canApprove && row.status === "requested" && (
                <>
                  <Button size="sm" onClick={() => decision.mutate({ id: row.id, decision: "approved" })}>Approve</Button>
                  <Button size="sm" variant="ghost" onClick={() => decision.mutate({ id: row.id, decision: "declined" })}>Decline</Button>
                </>
              )}
              {((row.staff_id === myStaffId && row.status === "requested") || ((canApprove || row.staff_id === myStaffId) && row.status === "approved")) && (
                <Button size="sm" variant="ghost" disabled={decision.isPending} onClick={() => decision.mutate({ id: row.id, decision: "cancelled" })}>Cancel leave</Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}