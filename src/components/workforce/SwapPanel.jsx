import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { refreshSetup } from "@/lib/hospital/refresh";
import { decideSwap, requestSwap } from "@/lib/hospital/requests";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import { useColleagueShifts } from "@/lib/hospital/workforceQueries";
import SelectField from "@/components/ui/select-field";

const TONE = { requested: "warning", counterparty_agreed: "info", approved: "success", declined: "danger", cancelled: "neutral" };

export default function SwapPanel({ rows = [], myAssignments = [], canApprove, myStaffId }) {
  const queryClient = useQueryClient();
  const submit = useAction(requestSwap);
  const decide = useAction(decideSwap);
  const [form, setForm] = useState({ assignmentId: "", targetAssignmentId: "", reason: "" });
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const mine = myAssignments.filter((a) => ["published", "changed"].includes(a.status));
  const chosen = mine.find((a) => a.id === form.assignmentId);
  const colleagues = useColleagueShifts(chosen?.unit_id, !!chosen);

  const refresh = () => refreshSetup(queryClient);

  const create = useMutation({
    mutationFn: () =>
      submit({
        data: {
          assignmentId: form.assignmentId,
          targetAssignmentId: form.targetAssignmentId,
          reason: form.reason || undefined,
        },
      }),
    onSuccess: () => {
      refresh();
      toast.success("Swap proposed — a manager checks licence and rest rules before approving.");
      setForm({ assignmentId: "", targetAssignmentId: "", reason: "" });
    },
  });

  const decision = useMutation({
    mutationFn: (payload) => decide({ data: payload }),
    onSuccess: () => {
      refresh();
      toast.success("Swap updated");
    },
  });

  return (
    <div className="space-y-4">
      <div className="space-y-3 border-b border-border p-4">
        <p className="font-heading text-[12.5px] font-semibold">Propose a swap</p>
        <Field label="My shift">
          <SelectField className={inputClass} value={form.assignmentId} onChange={(e) => { set("assignmentId", e.target.value); set("targetAssignmentId", ""); }}>
            <option value="">Choose one of my published shifts…</option>
            {mine.map((a) => (
              <option key={a.id} value={a.id}>
                {a.date} · {a.shift_code} {a.shift_name} · {a.unit_name}
              </option>
            ))}
          </SelectField>
        </Field>
        <Field label="Their shift" hint={chosen ? "Only colleagues in the same department are shown." : "Pick your shift first."}>
          <SelectField
            className={inputClass}
            value={form.targetAssignmentId}
            onChange={(e) => set("targetAssignmentId", e.target.value)}
            disabled={!chosen}
          >
            <option value="">Choose a colleague&apos;s shift…</option>
            {(colleagues.data || []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.date} · {a.shift_code} {a.shift_name} · {a.staff_name}
              </option>
            ))}
          </SelectField>
        </Field>
        <Field label="Reason">
          <input className={inputClass} value={form.reason} onChange={(e) => set("reason", e.target.value)} maxLength={300} />
        </Field>
        <ErrorNote error={create.error || decision.error} />
        <Button onClick={() => create.mutate()} disabled={create.isPending || !form.assignmentId || !form.targetAssignmentId}>
          {create.isPending ? "Sending…" : "Propose swap"}
        </Button>
      </div>

      <ul className="divide-y divide-border">
        {rows.length === 0 && <li className="px-4 py-6 text-center text-[12px] text-muted-foreground">No swaps.</li>}
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
            <span className="text-[12px] font-medium">{row.from_staff_name}</span>
            <span className="font-mono text-[11px] text-muted-foreground">{row.from_date} {row.from_shift}</span>
            <span className="text-[11px] text-muted-foreground">↔</span>
            <span className="text-[12px] font-medium">{row.to_staff_name}</span>
            <span className="font-mono text-[11px] text-muted-foreground">{row.to_date} {row.to_shift}</span>
            <StatusPill tone={TONE[row.status] || "neutral"}>{row.status.replace(/_/g, " ")}</StatusPill>
            {row.checks?.length > 0 && <span className="text-[10.5px] text-muted-foreground">{row.checks.join(" · ")}</span>}
            <div className="ml-auto flex gap-1">
              {canApprove && ["requested", "counterparty_agreed"].includes(row.status) && (
                <>
                  <Button size="sm" onClick={() => decision.mutate({ id: row.id, decision: "approved" })}>Approve</Button>
                  <Button size="sm" variant="ghost" onClick={() => decision.mutate({ id: row.id, decision: "declined" })}>Decline</Button>
                </>
              )}
              {row.from_staff_id === myStaffId && row.status === "requested" && (
                <Button size="sm" variant="ghost" onClick={() => decision.mutate({ id: row.id, decision: "cancelled" })}>Cancel</Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}