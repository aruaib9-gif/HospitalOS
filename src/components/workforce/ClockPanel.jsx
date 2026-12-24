import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { LogIn, LogOut } from "lucide-react";
import { clockIn, clockOut } from "@/lib/hospital/attendance";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import SelectField from "@/components/ui/select-field";

export default function ClockPanel({ schedule }) {
  const queryClient = useQueryClient();
  const punchIn = useAction(clockIn);
  const punchOut = useAction(clockOut);
  const [unitId, setUnitId] = useState("");
  const [code, setCode] = useState("");

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["hos", "workforce"] });
  const todayShift = (schedule?.assignments || []).find((a) => a.date === schedule?.today);

  const inMutation = useMutation({
    mutationFn: () => punchIn({ data: { unitId: unitId || todayShift?.unit_id, code } }),
    onSuccess: (result) => {
      refresh();
      toast.success(
        result.lateMinutes ? `Clocked in — ${result.lateMinutes} minutes late` : "Clocked in. Have a good shift.",
      );
      setCode("");
    },
  });

  const outMutation = useMutation({
    mutationFn: () => punchOut({ data: { unitId: unitId || todayShift?.unit_id } }),
    onSuccess: (result) => {
      refresh();
      toast.success(`Clocked out after ${result.workedHours} h`);
    },
  });

  const clockedIn = schedule?.clockState === "in";

  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill tone={clockedIn ? "success" : "neutral"}>
          {clockedIn ? "On shift" : "Not clocked in"}
        </StatusPill>
        {todayShift ? (
          <span className="text-[12px] text-muted-foreground">
            Today: {todayShift.shift_code} {todayShift.shift_name} · {todayShift.unit_name}
          </span>
        ) : (
          <span className="text-[12px] text-muted-foreground">No published shift today.</span>
        )}
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Ward">
          <SelectField className={inputClass} value={unitId || todayShift?.unit_id || ""} onChange={(e) => setUnitId(e.target.value)}>
            <option value="">Choose the ward…</option>
            {(schedule?.units || []).map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </SelectField>
        </Field>
        {!clockedIn && (
          <Field label="Ward code" hint="Printed on the ward poster — it proves you are on the ward.">
            <input
              className={inputClass}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="WARD-ICU-4F2A"
              maxLength={40}
            />
          </Field>
        )}
      </div>

      <ErrorNote error={inMutation.error || outMutation.error} />

      <div className="flex gap-2">
        {!clockedIn ? (
          <Button onClick={() => inMutation.mutate()} disabled={inMutation.isPending || !code.trim()}>
            <LogIn className="h-3.5 w-3.5" />
            {inMutation.isPending ? "Recording…" : "Clock in"}
          </Button>
        ) : (
          <Button variant="outline" onClick={() => outMutation.mutate()} disabled={outMutation.isPending}>
            <LogOut className="h-3.5 w-3.5" />
            {outMutation.isPending ? "Recording…" : "Clock out"}
          </Button>
        )}
      </div>
    </div>
  );
}