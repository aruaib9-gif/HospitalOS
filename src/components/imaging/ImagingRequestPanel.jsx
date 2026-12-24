import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { requestImaging } from "@/lib/hospital/imaging";
import { useImagingCatalogue } from "@/lib/hospital/queries";
import { MODALITY_META, modalityLabel } from "@/lib/hospital/imagingReference";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import SelectField from "@/components/ui/select-field";

const STATUS_TONE = {
  requested: "warning",
  awaiting_preauth: "warning",
  awaiting_approval: "danger",
  protocolled: "info",
  scheduled: "info",
  arrived: "primary",
  in_progress: "primary",
  acquired: "primary",
  preliminary: "primary",
  final: "success",
  released: "success",
  cancelled: "neutral",
  not_performed: "danger",
};

const chipClass =
  "rounded-full border border-border bg-card px-2.5 py-1 text-[11px] text-foreground hover:bg-muted";

export default function ImagingRequestPanel({ encounterId, patient, orders = [] }) {
  const { data: cat } = useImagingCatalogue();
  const queryClient = useQueryClient();
  const submit = useAction(requestImaging);

  const [modality, setModality] = useState("xray");
  const [selected, setSelected] = useState([]);
  const [laterality, setLaterality] = useState("none");
  const [indication, setIndication] = useState("");
  const [urgency, setUrgency] = useState("routine");
  const [pregnancy, setPregnancy] = useState("not_applicable");

  const procedures = cat?.procedures || [];
  const byModality = useMemo(
    () => procedures.filter((p) => p.modality === modality),
    [procedures, modality],
  );
  const selectedDefs = procedures.filter((p) => selected.includes(p.code));

  const female = (patient?.sex || "").toLowerCase() === "female";
  const needsPregnancy =
    female && selectedDefs.some((p) => p.requires_pregnancy_check);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["hos", "encounter", encounterId] });
    queryClient.invalidateQueries({ queryKey: ["hos", "imaging"] });
    queryClient.invalidateQueries({ queryKey: ["hos", "board"] });
    queryClient.invalidateQueries({ queryKey: ["hos", "patient"] });
  };

  const mutation = useMutation({
    mutationFn: () =>
      submit({
        data: {
          encounterId,
          items: selected.map((code) => ({ code, laterality })),
          clinicalIndication: indication,
          urgency,
          pregnancyStatus: needsPregnancy ? pregnancy : "not_applicable",
        },
      }),
    onSuccess: (result) => {
      invalidate();
      setSelected([]);
      setIndication("");
      toast.success(
        result.held
          ? "Requested and charged — held for a radiologist decision"
          : "Requested and charged",
      );
    },
  });

  const toggle = (code) =>
    setSelected((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));

  const active = orders.filter((o) => !["cancelled", "not_performed"].includes(o.status));

  return (
    <Panel title="Imaging" meta={`${orders.length} · RIS`}>
      <div className="space-y-3 px-5 py-4">
        {active.length > 0 && (
          <div className="space-y-1.5">
            {active.slice(0, 6).map((order) => (
              <div key={order.id} className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 text-[12px]">
                  {order.procedure_name}
                  {order.laterality && order.laterality !== "none" && (
                    <span className="ml-1 font-semibold uppercase text-[hsl(var(--critical))]">
                      {order.laterality}
                    </span>
                  )}
                  <span className="ml-1.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                    {modalityLabel(order.modality)}
                  </span>
                </span>
                <StatusPill tone={STATUS_TONE[order.status] || "neutral"}>
                  {String(order.status).replace(/_/g, " ")}
                </StatusPill>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          {Object.keys(MODALITY_META).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setModality(key)}
              className={
                key === modality
                  ? "rounded-full bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground"
                  : chipClass
              }
            >
              {MODALITY_META[key].label}
            </button>
          ))}
        </div>

        <div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-border p-2">
          {byModality.length === 0 ? (
            <p className="px-1 py-2 text-[11.5px] text-muted-foreground">
              No {modalityLabel(modality)} procedures in the catalogue.
            </p>
          ) : (
            byModality.map((procedure) => (
              <label
                key={procedure.code}
                className="flex items-start gap-2 rounded-md px-1.5 py-1.5 text-[12px] hover:bg-muted/60"
              >
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={selected.includes(procedure.code)}
                  onChange={() => toggle(procedure.code)}
                />
                <span className="min-w-0 flex-1 leading-snug">
                  {procedure.name}
                  {procedure.contrast && (
                    <span className="ml-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
                      contrast
                    </span>
                  )}
                  {procedure.prep_instructions && (
                    <span className="mt-0.5 block text-[10.5px] text-muted-foreground">
                      {procedure.prep_instructions}
                    </span>
                  )}
                </span>
              </label>
            ))
          )}
        </div>

        {selected.length > 0 && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Side">
                <SelectField className={inputClass} value={laterality} onChange={(e) => setLaterality(e.target.value)}>
                  <option value="none">Not applicable</option>
                  <option value="left">Left</option>
                  <option value="right">Right</option>
                  <option value="bilateral">Bilateral</option>
                </SelectField>
              </Field>
              <Field label="Urgency">
                <SelectField className={inputClass} value={urgency} onChange={(e) => setUrgency(e.target.value)}>
                  <option value="routine">Routine</option>
                  <option value="urgent">Urgent</option>
                  <option value="stat">STAT</option>
                </SelectField>
              </Field>
            </div>

            {needsPregnancy && (
              <Field
                label="Pregnancy status"
                hint="Required for a woman of child-bearing age. 'Possibly pregnant' holds the study for a radiologist."
              >
                <SelectField className={inputClass} value={pregnancy} onChange={(e) => setPregnancy(e.target.value)}>
                  <option value="not_applicable">Not answered</option>
                  <option value="not_pregnant">Not pregnant</option>
                  <option value="possibly_pregnant">Possibly pregnant</option>
                  <option value="pregnant">Pregnant</option>
                </SelectField>
              </Field>
            )}

            <Field label="Clinical indication" hint="Justification is mandatory for every ionising study.">
              <textarea
                className={inputClass}
                rows={2}
                value={indication}
                onChange={(e) => setIndication(e.target.value)}
                maxLength={400}
                placeholder="e.g. Persistent cough for 3 weeks, query pneumonia"
              />
            </Field>
          </>
        )}

        <ErrorNote error={mutation.error} />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-muted-foreground">
            {selected.length ? `${selected.length} selected` : "Select a procedure"}
          </span>
          <Button
            onClick={() => mutation.mutate()}
            disabled={
              selected.length === 0 ||
              indication.trim().length < 3 ||
              (needsPregnancy && pregnancy === "not_applicable") ||
              mutation.isPending
            }
          >
            {mutation.isPending ? "Requesting…" : "Request and charge"}
          </Button>
        </div>
      </div>
    </Panel>
  );
}