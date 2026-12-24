import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { assignTeleradiologist, revokeTeleradiology } from "@/lib/hospital/imagingReporting";
import { useTeleradiology } from "@/lib/hospital/queries";
import { formatDateTime } from "@/lib/hospital/format";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import SelectField from "@/components/ui/select-field";

const toLocal = (date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

export default function TeleradiologyPanel() {
  const { data } = useTeleradiology();
  const queryClient = useQueryClient();
  const assign = useAction(assignTeleradiologist);
  const revoke = useAction(revokeTeleradiology);

  const [form, setForm] = useState({
    staffProfileId: "",
    modalities: [],
    windowStart: toLocal(new Date()),
    windowEnd: toLocal(new Date(Date.now() + 24 * 3600_000)),
    note: "",
  });
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["hos", "imaging"] });

  const assignMutation = useMutation({
    mutationFn: () =>
      assign({
        data: {
          staffProfileId: form.staffProfileId,
          modalities: form.modalities,
          windowStart: new Date(form.windowStart).toISOString(),
          windowEnd: new Date(form.windowEnd).toISOString(),
          note: form.note || undefined,
        },
      }),
    onSuccess: () => { refresh(); toast.success("Assigned"); },
  });

  const revokeMutation = useMutation({
    mutationFn: (assignmentId) => revoke({ data: { assignmentId } }),
    onSuccess: () => { refresh(); toast.success("Access revoked"); },
  });

  const rows = data?.rows || [];
  const radiologists = data?.radiologists || [];
  const modalities = data?.modalities || [];

  return (
    <Panel title="External teleradiology" meta={`${rows.filter((r) => r.live).length} live`}>
      <div className="space-y-3 px-5 py-4">
        <p className="text-[11.5px] leading-relaxed text-muted-foreground">
          An external radiologist sees only the studies in their assignment, for the window, with
          demographics minimised to name, age, sex, MRN and indication. When the window closes the
          study is closed to them, and an attempt is audited.
        </p>

        {!data?.setting?.teleradiology_enabled && (
          <p className="rounded-lg border border-[hsl(var(--warning))]/30 bg-[hsl(var(--warning))]/[0.06] px-3 py-2 text-[11.5px]">
            External teleradiology is switched off. Enable it in the imaging policy above before
            assigning anyone.
          </p>
        )}

        {rows.length > 0 && (
          <div className="space-y-1.5">
            {rows.map((row) => (
              <div key={row.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-2">
                <span className="min-w-0 flex-1 text-[12px]">
                  {row.radiologist_name}
                  <span className="ml-2 text-[10.5px] text-muted-foreground">
                    {formatDateTime(row.window_start)} → {formatDateTime(row.window_end)}
                    {row.modalities?.length ? ` · ${row.modalities.join(", ")}` : " · all modalities"}
                  </span>
                </span>
                <StatusPill tone={row.live ? "success" : "neutral"}>{row.status}</StatusPill>
                {row.status === "active" && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => revokeMutation.mutate(row.id)}
                    disabled={revokeMutation.isPending}
                  >
                    Revoke
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}

        {data?.canAssign && (
          <div className="space-y-2 rounded-lg border border-border p-3">
            <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              New assignment
            </p>
            {radiologists.length === 0 ? (
              <p className="text-[11.5px] text-muted-foreground">
                No staff profile holds the external teleradiologist role yet. Invite them from Staff
                &amp; roles first.
              </p>
            ) : (
              <Field label="Radiologist">
                <SelectField
                  className={inputClass}
                  value={form.staffProfileId}
                  onChange={(e) => set("staffProfileId", e.target.value)}
                >
                  <option value="">Choose…</option>
                  {radiologists.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name} · {person.email}
                    </option>
                  ))}
                </SelectField>
              </Field>
            )}
            <div className="flex flex-wrap gap-1.5">
              {modalities.map((modality) => (
                <button
                  key={modality.key}
                  type="button"
                  onClick={() =>
                    set(
                      "modalities",
                      form.modalities.includes(modality.key)
                        ? form.modalities.filter((m) => m !== modality.key)
                        : [...form.modalities, modality.key],
                    )
                  }
                  className={
                    form.modalities.includes(modality.key)
                      ? "rounded-full bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground"
                      : "rounded-full border border-border bg-card px-2.5 py-1 text-[11px] hover:bg-muted"
                  }
                >
                  {modality.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Window starts">
                <input type="datetime-local" className={inputClass} value={form.windowStart} onChange={(e) => set("windowStart", e.target.value)} />
              </Field>
              <Field label="Window ends">
                <input type="datetime-local" className={inputClass} value={form.windowEnd} onChange={(e) => set("windowEnd", e.target.value)} />
              </Field>
            </div>
            <ErrorNote error={assignMutation.error} />
            <div className="flex justify-end">
              <Button
                size="sm"
                onClick={() => assignMutation.mutate()}
                disabled={!form.staffProfileId || assignMutation.isPending}
              >
                Assign
              </Button>
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}