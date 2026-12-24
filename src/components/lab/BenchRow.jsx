import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { enterResult } from "@/lib/hospital/lab";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import { sectionLabel } from "@/lib/hospital/labReference";
import { waitLabel } from "@/lib/hospital/format";
import SelectField from "@/components/ui/select-field";

const PRIORITY_TONE = { urgent: "warning", stat: "danger" };

export default function BenchRow({ order }) {
  const [value, setValue] = useState("");
  const [comment, setComment] = useState("");
  const [method, setMethod] = useState("");
  const [flagOverride, setFlagOverride] = useState("normal");
  const queryClient = useQueryClient();
  const save = useAction(enterResult);
  const numeric = order.result_kind === "numeric";

  const mutation = useMutation({
    mutationFn: () =>
      save({
        data: {
          orderId: order.id,
          value,
          comment: comment || undefined,
          method: method || undefined,
          flagOverride: numeric ? undefined : flagOverride,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "lab"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "board"] });
      toast.success("Result saved for validation");
      setValue("");
      setComment("");
    },
  });

  const parsed = Number(value);
  const outside =
    numeric &&
    value.trim() !== "" &&
    !Number.isNaN(parsed) &&
    ((order.range_low != null && parsed < order.range_low) ||
      (order.range_high != null && parsed > order.range_high));

  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-foreground">
            {order.test_name}
            <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
              {order.test_code} · {sectionLabel(order.section)}
            </span>
            {order.priority !== "routine" && (
              <StatusPill tone={PRIORITY_TONE[order.priority] || "warning"}>
                {order.priority}
              </StatusPill>
            )}
          </p>
          <p className="mt-0.5 text-[11.5px] text-muted-foreground">
            {order.patient_name} · {order.mrn} · {order.age ?? "—"} yrs · {order.sex || "—"}
          </p>
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            ref {order.range_label || "—"} · {order.container || order.specimen}
          </p>
        </div>

        {order.tat_overdue ? (
          <StatusPill tone="danger">overdue {waitLabel(order.tat_due_at)}</StatusPill>
        ) : (
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            TAT {order.tat_hours || "—"} h
          </span>
        )}
      </div>

      <form
        className="mt-3 grid gap-2 sm:grid-cols-[1fr_120px_1fr_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          if (value.trim()) mutation.mutate();
        }}
      >
        <Field label={numeric ? `Value (${order.range_unit || "unit"})` : "Result"}>
          <input
            className={inputClass}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            inputMode={numeric ? "decimal" : "text"}
            placeholder={numeric ? "e.g. 9.8" : "e.g. No parasites seen"}
          />
        </Field>
        {numeric ? (
          <Field label="Method">
            <input
              className={inputClass}
              value={method}
              onChange={(event) => setMethod(event.target.value)}
              placeholder="e.g. Sysmex XN-330"
            />
          </Field>
        ) : (
          <Field label="Flag">
            <SelectField
              className={inputClass}
              value={flagOverride}
              onChange={(event) => setFlagOverride(event.target.value)}
            >
              <option value="normal">Normal</option>
              <option value="low">Low</option>
              <option value="high">High</option>
            </SelectField>
          </Field>
        )}
        <Field label="Comment">
          <input
            className={inputClass}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="Optional"
          />
        </Field>
        <div className="flex items-end">
          <Button type="submit" size="sm" disabled={!value.trim() || mutation.isPending}>
            Save
          </Button>
        </div>
        <div className="sm:col-span-4">
          {outside && (
            <p className="text-[11px] text-[hsl(var(--warning))]">
              Outside the reference range — the flag is computed on save.
            </p>
          )}
          <ErrorNote error={mutation.error} />
        </div>
      </form>
    </li>
  );
}