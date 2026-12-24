import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import Link from "next/link";
import { toast } from "sonner";
import { orderLabTests } from "@/lib/hospital/lab";
import { acknowledgeAlert } from "@/lib/hospital/labAlerts";
import { useLabAlerts, useLabCatalogue, useWorkspace } from "@/lib/hospital/queries";
import { FLAG_LABEL, FLAG_TONE, LAB_SECTIONS } from "@/lib/hospital/labReference";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import SelectField from "@/components/ui/select-field";

const STATUS_TONE = {
  ordered: "warning",
  collected: "info",
  received: "info",
  in_progress: "info",
  resulted: "primary",
  validated: "primary",
  released: "success",
  rejected: "danger",
  cancelled: "neutral",
};

const chipClass =
  "rounded-full border border-border bg-card px-2.5 py-1 text-[11px] text-foreground hover:bg-muted";

export default function LabOrderPanel({ encounterId, patientId, orders }) {
  const { data: cat } = useLabCatalogue();
  const alerts = useLabAlerts();
  const workspace = useWorkspace();
  const canOrder = (workspace.data?.permissions || []).includes("lab.order");
  const queryClient = useQueryClient();
  const submit = useAction(orderLabTests);
  const acknowledge = useAction(acknowledgeAlert);

  const [selected, setSelected] = useState([]);
  const [priority, setPriority] = useState("routine");
  const [clinicalInfo, setClinicalInfo] = useState("");
  const [panelCode, setPanelCode] = useState("");

  const tests = cat?.tests || [];
  const byCode = Object.fromEntries(tests.map((t) => [t.loinc_code, t]));
  const favourites = (cat?.favourites || []).map((code) => byCode[code]).filter(Boolean);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["hos", "encounter", encounterId] });
    queryClient.invalidateQueries({ queryKey: ["hos", "lab"] });
    queryClient.invalidateQueries({ queryKey: ["hos", "board"] });
    queryClient.invalidateQueries({ queryKey: ["hos", "patient"] });
  };

  const addTests = (codes) =>
    setSelected((prev) => [...new Set([...prev, ...codes])]);

  const mutation = useMutation({
    mutationFn: () =>
      submit({
        data: {
          encounterId,
          tests: selected,
          priority,
          clinicalInfo: clinicalInfo || undefined,
          panelCode: panelCode || undefined,
        },
      }),
    onSuccess: () => {
      invalidate();
      setSelected([]);
      setClinicalInfo("");
      setPanelCode("");
      toast.success("Ordered and charged");
    },
  });

  const ack = useMutation({
    mutationFn: (alertId) => acknowledge({ data: { alertId } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "lab"] });
      toast.success("Acknowledged");
    },
  });

  const openAlerts = (alerts.data?.alerts || []).filter(
    (a) => a.patient_id === patientId && ["open", "escalated"].includes(a.status),
  );

  return (
    <Panel title="Investigations" meta={`${orders.length} · LOINC`}>
      <div className="space-y-3 px-5 py-4">
        {openAlerts.length > 0 && (
          <div className="space-y-2 rounded-lg border border-[hsl(var(--critical))]/30 bg-[hsl(var(--critical))]/[0.05] p-3">
            {openAlerts.map((alert) => (
              <div key={alert.id} className="flex flex-wrap items-center gap-2">
                <p className="min-w-0 flex-1 text-[12px] text-foreground">
                  <span className="font-medium">Critical: </span>
                  {alert.test_name} {alert.value_text}
                </p>
                <Button size="sm" onClick={() => ack.mutate(alert.id)} disabled={ack.isPending}>
                  Acknowledge
                </Button>
              </div>
            ))}
          </div>
        )}

        {favourites.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">
              Frequent
            </span>
            {favourites.map((test) => (
              <button
                key={test.loinc_code}
                type="button"
                className={chipClass}
                onClick={() => addTests([test.loinc_code])}
              >
                {test.name}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">
            Panels
          </span>
          {(cat?.panels || []).map((panel) => (
            <button
              key={panel.code}
              type="button"
              className={chipClass}
              onClick={() => {
                addTests(panel.test_codes);
                setPanelCode(panel.code);
              }}
            >
              {panel.name}
            </button>
          ))}
        </div>

        {selected.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-muted/40 p-2">
            {selected.map((code) => (
              <span
                key={code}
                className="inline-flex items-center gap-1 rounded-full bg-card px-2 py-0.5 text-[11px] text-foreground"
              >
                {byCode[code]?.name || code}
                <button
                  type="button"
                  aria-label={`Remove ${byCode[code]?.name || code}`}
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => setSelected((prev) => prev.filter((c) => c !== code))}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <SelectField
            className={`${inputClass} min-w-0 flex-1`}
            value=""
            onChange={(event) => event.target.value && addTests([event.target.value])}
            aria-label="Add a laboratory test"
          >
            <option value="">Add a test…</option>
            {LAB_SECTIONS.map((section) => {
              const group = tests.filter((t) => t.section === section.key);
              if (!group.length) return null;
              return (
                <optgroup key={section.key} label={section.label}>
                  {group.map((test) => (
                    <option key={test.loinc_code} value={test.loinc_code}>
                      {test.name} ({test.loinc_code})
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </SelectField>
          <SelectField
            className={`${inputClass} w-[110px]`}
            value={priority}
            onChange={(event) => setPriority(event.target.value)}
            aria-label="Priority"
          >
            <option value="routine">Routine</option>
            <option value="urgent">Urgent</option>
            <option value="stat">STAT</option>
          </SelectField>
          <Button
            size="sm"
            disabled={!selected.length || mutation.isPending || !canOrder}
            onClick={() => mutation.mutate()}
          >
            Order
          </Button>
        </div>

        <input
          className={inputClass}
          value={clinicalInfo}
          onChange={(event) => setClinicalInfo(event.target.value)}
          placeholder="Clinical information for the laboratory (optional)"
          aria-label="Clinical information"
        />

        <ErrorNote error={mutation.error || ack.error} />

        {orders.length > 0 && (
          <ul className="divide-y divide-border border-t border-border">
            {orders.map((order) => (
              <li key={order.id} className="flex flex-wrap items-center gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-medium text-foreground">{order.test_name}</p>
                  <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                    {order.test_code} · {order.specimen} · {order.priority}
                  </p>
                </div>
                {order.result_value && (
                  <span className="font-mono text-[11px] text-foreground tnum">
                    {order.result_value} {order.result_unit || ""}
                  </span>
                )}
                <StatusPill tone={FLAG_TONE[order.result_flag] || STATUS_TONE[order.status] || "neutral"}>
                  {FLAG_LABEL[order.result_flag] || order.result_flag || order.status}
                </StatusPill>
                <Link
                  href={`/lab/${order.id}`}
                  className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-primary underline"
                >
                  report
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}