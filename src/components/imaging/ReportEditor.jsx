import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import {
  addReportAddendum,
  markReportEnteredInError,
  releaseReport,
  saveReportDraft,
  signReport,
} from "@/lib/hospital/imagingReporting";
import {
  CRITICAL_CATEGORIES,
  REPORT_TEMPLATES,
  templatesForModality,
} from "@/lib/hospital/imagingReference";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import SelectField from "@/components/ui/select-field";

const STATUS_TONE = {
  draft: "warning",
  preliminary: "info",
  final: "success",
  amended: "primary",
  entered_in_error: "neutral",
};

export default function ReportEditor({ data }) {
  const { order, report, capabilities, reportHistory = [], addenda = [] } = data;
  const queryClient = useQueryClient();
  const saveDraft = useAction(saveReportDraft);
  const sign = useAction(signReport);
  const release = useAction(releaseReport);
  const addendumFn = useAction(addReportAddendum);
  const errorFn = useAction(markReportEnteredInError);

  const templates = templatesForModality(order.modality);
  const defaultTemplate =
    report?.template_code ||
    templates[0]?.code ||
    REPORT_TEMPLATES[REPORT_TEMPLATES.length - 1].code;

  const [templateCode, setTemplateCode] = useState(defaultTemplate);
  const [structured, setStructured] = useState(report?.structured || {});
  const [findings, setFindings] = useState(report?.findings || "");
  const [impression, setImpression] = useState(report?.impression || "");
  const [recommendation, setRecommendation] = useState(report?.recommendation || "");
  const [critical, setCritical] = useState(false);
  const [criticalCategory, setCriticalCategory] = useState("");
  const [criticalDescription, setCriticalDescription] = useState("");
  const [addendumBody, setAddendumBody] = useState("");
  const [addendumReason, setAddendumReason] = useState("");
  const [errorReason, setErrorReason] = useState("");
  const [wholeNormal, setWholeNormal] = useState(false);

  const template = templates.find((t) => t.code === templateCode) || templates[0];
  const signed = ["final", "released", "amended"].includes(report?.status);
  const locked = report?.status === "entered_in_error";

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["hos", "imaging"] });
    queryClient.invalidateQueries({ queryKey: ["hos", "imaging", "study", order.id] });
  };

  const draftMutation = useMutation({
    mutationFn: (preliminary) =>
      saveDraft({
        data: {
          orderId: order.id,
          templateCode,
          structured,
          findings,
          impression,
          recommendation,
          preliminary,
        },
      }),
    onSuccess: (_res, preliminary) => {
      refresh();
      toast.success(preliminary ? "Preliminary report saved" : "Draft saved");
    },
  });

  const signMutation = useMutation({
    mutationFn: () =>
      sign({
        data: {
          reportId: report.id,
          critical,
          criticalCategory: critical ? criticalCategory : undefined,
          criticalDescription: critical ? criticalDescription || undefined : undefined,
        },
      }),
    onSuccess: (result) => {
      refresh();
      toast.success(result.finding ? "Signed — the requesting doctor has been alerted" : "Report signed");
    },
  });

  const releaseMutation = useMutation({
    mutationFn: () => release({ data: { reportId: report.id, wholeNormal } }),
    onSuccess: () => {
      refresh();
      toast.success("Released to the requesting clinician");
    },
  });

  const addendumMutation = useMutation({
    mutationFn: () =>
      addendumFn({ data: { reportId: report.id, body: addendumBody, reason: addendumReason } }),
    onSuccess: () => {
      refresh();
      setAddendumBody("");
      setAddendumReason("");
      toast.success("Addendum added; the original is unchanged");
    },
  });

  const errorMutation = useMutation({
    mutationFn: () => errorFn({ data: { reportId: report.id, reason: errorReason } }),
    onSuccess: () => {
      refresh();
      toast.success("Report marked entered in error");
    },
  });

  const applyTemplate = (code) => {
    setTemplateCode(code);
    const next = templates.find((t) => t.code === code);
    if (next && !findings) setFindings(next.findings || "");
  };

  if (locked) {
    return (
      <Panel title="Report" meta="entered in error">
        <div className="space-y-2 px-5 py-4">
          <p className="text-[12.5px] leading-relaxed">
            This report was marked entered in error by {report.entered_in_error_by_name}. It is
            retained in the record, never deleted.
          </p>
          <p className="text-[11.5px] text-muted-foreground">{report.entered_in_error_reason}</p>
        </div>
      </Panel>
    );
  }

  return (
    <Panel
      title="Report"
      meta={report ? `v${report.version} · ${report.status}` : "not started"}
      action={
        report ? (
          <StatusPill tone={STATUS_TONE[report.status] || "neutral"}>
            {report.status.replace(/_/g, " ")}
          </StatusPill>
        ) : null
      }
    >
      <div className="space-y-3 px-5 py-4">
        {report?.signed_by_name && (
          <p className="text-[11.5px] leading-relaxed text-muted-foreground">
            Signed by {report.signed_by_name}
            {report.released_at ? " · released to the requesting clinician" : " · awaiting release"}
          </p>
        )}

        {!signed && (
          <>
            <Field label="Template">
              <SelectField className={inputClass} value={templateCode} onChange={(e) => applyTemplate(e.target.value)}>
                {templates.map((t) => (
                  <option key={t.code} value={t.code}>{t.name}</option>
                ))}
              </SelectField>
            </Field>

            {template?.fields?.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {template.fields.map((field) => (
                  <Field key={field.key} label={`${field.label}${field.unit ? ` (${field.unit})` : ""}`}>
                    {field.type === "select" ? (
                      <SelectField
                        className={inputClass}
                        value={structured[field.key] || ""}
                        onChange={(e) => setStructured((prev) => ({ ...prev, [field.key]: e.target.value }))}
                      >
                        <option value="">—</option>
                        {(field.options || []).map((option) => (
                          <option key={option} value={option}>{option}</option>
                        ))}
                      </SelectField>
                    ) : (
                      <input
                        type={field.type === "number" ? "number" : "text"}
                        className={inputClass}
                        value={structured[field.key] ?? ""}
                        onChange={(e) => setStructured((prev) => ({ ...prev, [field.key]: e.target.value }))}
                      />
                    )}
                  </Field>
                ))}
              </div>
            )}

            <Field label="Findings">
              <textarea
                className={inputClass}
                rows={7}
                value={findings}
                onChange={(e) => setFindings(e.target.value)}
                maxLength={6000}
              />
            </Field>
            <Field label="Impression" hint="Required before signing.">
              <textarea
                className={inputClass}
                rows={3}
                value={impression}
                onChange={(e) => setImpression(e.target.value)}
                maxLength={4000}
              />
            </Field>
            <Field label="Recommendation">
              <textarea
                className={inputClass}
                rows={2}
                value={recommendation}
                onChange={(e) => setRecommendation(e.target.value)}
                maxLength={2000}
              />
            </Field>

            <div className="space-y-2 rounded-lg border border-border p-3">
              <label className="flex items-center gap-2 text-[12px]">
                <input type="checkbox" checked={critical} onChange={(e) => setCritical(e.target.checked)} />
                This report contains a critical finding
              </label>
              {critical && (
                <>
                  <Field label="Category">
                    <SelectField
                      className={inputClass}
                      value={criticalCategory}
                      onChange={(e) => setCriticalCategory(e.target.value)}
                    >
                      <option value="">Choose…</option>
                      {CRITICAL_CATEGORIES.map((category) => (
                        <option key={category} value={category}>{category}</option>
                      ))}
                    </SelectField>
                  </Field>
                  <Field label="What must the clinician know" hint="No clinical detail is sent — only that the report is ready.">
                    <input
                      className={inputClass}
                      value={criticalDescription}
                      onChange={(e) => setCriticalDescription(e.target.value)}
                      maxLength={400}
                    />
                  </Field>
                </>
              )}
            </div>
          </>
        )}

        {signed && (
          <div className="space-y-3">
            {report?.impression && (
              <div>
                <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">Impression</p>
                <p className="mt-1 whitespace-pre-wrap text-[12.5px] leading-relaxed">{report.impression}</p>
              </div>
            )}
            {report?.findings && (
              <div>
                <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">Findings</p>
                <p className="mt-1 whitespace-pre-wrap text-[12.5px] leading-relaxed">{report.findings}</p>
              </div>
            )}
            {report?.critical && (
              <p className="rounded-lg border border-[hsl(var(--critical))]/30 bg-[hsl(var(--critical))]/[0.05] px-3 py-2 text-[11.5px]">
                Critical finding: {report.critical_category}
              </p>
            )}
            <div className="space-y-2 rounded-lg border border-border p-3">
              <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                Addendum — the original stays as signed
              </p>
              <Field label="Addendum">
                <textarea
                  className={inputClass}
                  rows={3}
                  value={addendumBody}
                  onChange={(e) => setAddendumBody(e.target.value)}
                  maxLength={4000}
                />
              </Field>
              <Field label="Reason">
                <input
                  className={inputClass}
                  value={addendumReason}
                  onChange={(e) => setAddendumReason(e.target.value)}
                  maxLength={300}
                />
              </Field>
              <Button
                size="sm"
                variant="outline"
                onClick={() => addendumMutation.mutate()}
                disabled={addendumBody.trim().length < 3 || addendumReason.trim().length < 3 || addendumMutation.isPending}
              >
                Add addendum
              </Button>
            </div>

            {addenda.length > 0 && (
              <div className="space-y-2">
                <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                  Addenda
                </p>
                {addenda.map((entry) => (
                  <div key={entry.id} className="rounded-lg border border-border px-3 py-2">
                    <p className="text-[11px] text-muted-foreground">
                      v{entry.version} · {entry.author_name} · {entry.reason}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-[12px] leading-relaxed">{entry.body}</p>
                  </div>
                ))}
              </div>
            )}

            {reportHistory.length > 1 && (
              <p className="text-[11px] text-muted-foreground">
                {reportHistory.length} versions retained. The signed original is never overwritten.
              </p>
            )}

            {capabilities.reportError && (
              <div className="space-y-2 rounded-lg border border-border p-3">
                <Field label="Mark entered in error" hint="For a wrong report. It is retained, not deleted.">
                  <input className={inputClass} value={errorReason} onChange={(e) => setErrorReason(e.target.value)} maxLength={300} />
                </Field>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => errorMutation.mutate()}
                  disabled={errorReason.trim().length < 5 || errorMutation.isPending}
                >
                  Mark entered in error
                </Button>
              </div>
            )}
          </div>
        )}

        <ErrorNote error={draftMutation.error || signMutation.error || releaseMutation.error || addendumMutation.error || errorMutation.error} />

        <div className="flex flex-wrap items-center gap-2">
          {!signed && capabilities.draft && (
            <>
              <Button variant="outline" size="sm" onClick={() => draftMutation.mutate(false)} disabled={draftMutation.isPending}>
                Save draft
              </Button>
              <Button variant="outline" size="sm" onClick={() => draftMutation.mutate(true)} disabled={draftMutation.isPending}>
                Save preliminary
              </Button>
            </>
          )}
          {!signed && capabilities.sign && report && (
            <Button
              size="sm"
              onClick={() => signMutation.mutate()}
              disabled={signMutation.isPending || (critical && !criticalCategory)}
            >
              Sign report
            </Button>
          )}
          {report?.status === "final" && !report.released_at && !report.critical && capabilities.release && (
            <label className="flex items-center gap-1.5 text-[12px]">
              <input type="checkbox" checked={wholeNormal} onChange={(e) => setWholeNormal(e.target.checked)} />
              The whole report is normal
            </label>
          )}
          {report?.status === "final" && capabilities.release && (
            <Button size="sm" onClick={() => releaseMutation.mutate()} disabled={releaseMutation.isPending}>
              Release to requester
            </Button>
          )}
          {report && (
            <Button variant="ghost" size="sm" onClick={() => window.print()}>
              Print A4
            </Button>
          )}
        </div>

        {!report && !capabilities.draft && (
          <p className="text-[11.5px] text-muted-foreground">
            Your role can open the study but not write the report.
          </p>
        )}
      </div>
    </Panel>
  );
}