import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { releaseResult, validateResult } from "@/lib/hospital/lab";
import { useAuth } from "@/lib/AuthContext";
import { useWorkspace } from "@/lib/hospital/queries";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import { FLAG_LABEL, FLAG_TONE, isCriticalFlag } from "@/lib/hospital/labReference";
import { formatTime } from "@/lib/hospital/format";

export default function ValidationRow({ order, stage, policy, licence }) {
  const { user } = useAuth();
  const [wholeNormal, setWholeNormal] = useState(false);
  const workspace = useWorkspace();
  const perms = workspace.data?.permissions || [];
  const canValidate = perms.includes("result.validate");
  const canRelease =
    perms.includes("result.release") && workspace.data?.staff?.staff_role === "lab_scientist";
  const queryClient = useQueryClient();
  const validate = useAction(validateResult);
  const release = useAction(releaseResult);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["hos", "lab"] });
    queryClient.invalidateQueries({ queryKey: ["hos", "board"] });
    queryClient.invalidateQueries({ queryKey: ["hos", "patient"] });
  };

  const validateMutation = useMutation({
    mutationFn: () => validate({ data: { orderId: order.id } }),
    onSuccess: () => {
      invalidate();
      toast.success("Technically validated");
    },
  });

  const releaseMutation = useMutation({
    mutationFn: () => release({ data: { orderId: order.id, wholeNormal } }),
    onSuccess: (result) => {
      invalidate();
      toast.success(
        result?.alert ? "Released — critical alert sent to the ordering clinician" : "Result released",
      );
    },
  });

  const samePerson =
    policy?.secondPersonValidation !== false && order.entered_by_id === user?.id;
  const critical = isCriticalFlag(order.result_flag);
  // A result in words carries "normal" by default, so a person has to say so
  // before the patient may see it without a clinician.
  const inWords = order.result_flag === "normal" && !Number.isFinite(Number(order.result_value));

  return (
    <li className="px-5 py-3.5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-foreground">
            {order.test_name}
            <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
              {order.test_code}
            </span>
            {critical && <StatusPill tone="danger">critical</StatusPill>}
            {order.result_version > 1 && (
              <StatusPill tone="info">v{order.result_version}</StatusPill>
            )}
          </p>
          <p className="mt-0.5 text-[11.5px] text-muted-foreground">
            {order.patient_name} · {order.mrn} · {order.age ?? "—"} yrs · {order.sex || "—"}
          </p>
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            entered by {order.entered_by_name} · {formatTime(order.resulted_at)} · ref{" "}
            {order.reference_range || "—"}
          </p>
          {samePerson && (
            <p className="mt-1 text-[11px] text-[hsl(var(--warning))]">
              You entered this result; a second scientist must validate it.
            </p>
          )}
        </div>

        <div className="text-right">
          <p className="font-mono text-[14px] text-foreground tnum">
            {order.result_value} {order.result_unit || ""}
          </p>
          <StatusPill tone={FLAG_TONE[order.result_flag] || "neutral"}>
            {FLAG_LABEL[order.result_flag] || order.result_flag || "—"}
          </StatusPill>
        </div>

        {stage === "validate" ? (
          canValidate && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => validateMutation.mutate()}
              disabled={validateMutation.isPending || samePerson || licence?.ok === false}
            >
              Validate
            </Button>
          )
        ) : (
          canRelease && (
            <div className="space-y-2">
              {inWords && (
                <label className="flex items-center gap-1.5 text-[12px]">
                  <input type="checkbox" checked={wholeNormal} onChange={(e) => setWholeNormal(e.target.checked)} />
                  The whole result is normal
                </label>
              )}
              <Button
                size="sm"
                onClick={() => releaseMutation.mutate()}
                disabled={releaseMutation.isPending || licence?.ok === false}
              >
                Release
              </Button>
            </div>
          )
        )}
      </div>

      {(validateMutation.error || releaseMutation.error) && (
        <div className="mt-2">
          <ErrorNote error={validateMutation.error || releaseMutation.error} />
        </div>
      )}
      {licence && !licence.ok && (
        <p className="mt-1 text-[11px] text-[hsl(var(--critical))]">{licence.message}</p>
      )}
    </li>
  );
}