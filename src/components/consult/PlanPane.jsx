import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { CalendarClock, Send, Stethoscope } from "lucide-react";
import { toast } from "sonner";
import { saveFollowUp, saveReferral, setDiagnosisState } from "@/lib/hospital/clinical-record";
import { formatDateTime } from "@/lib/hospital/format";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import DiagnosisSearch from "@/components/consult/DiagnosisSearch";
import DocumentPanel from "@/components/consult/DocumentPanel";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import SelectField from "@/components/ui/select-field";

const TYPE_TONE = { provisional: "warning", differential: "info", final: "success" };

export default function PlanPane({ data, encounterId, children }) {
  const queryClient = useQueryClient();
  const followUp = useAction(saveFollowUp);
  const referral = useAction(saveReferral);
  const setState = useAction(setDiagnosisState);

  const [dueDate, setDueDate] = useState("");
  const [reason, setReason] = useState("");
  const [referralOpen, setReferralOpen] = useState(false);
  const [referralForm, setReferralForm] = useState({
    toFacility: "",
    toClinician: "",
    reason: "",
    urgency: "routine",
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["hos", "consult", encounterId] });
    queryClient.invalidateQueries({ queryKey: ["hos", "timeline"] });
  };

  const followUpMutation = useMutation({
    mutationFn: () => followUp({ data: { encounterId, dueDate, reason } }),
    onSuccess: () => {
      invalidate();
      setDueDate("");
      setReason("");
      toast.success("Follow-up recorded");
    },
  });

  const referralMutation = useMutation({
    mutationFn: () => referral({ data: { encounterId, ...referralForm } }),
    onSuccess: () => {
      invalidate();
      setReferralOpen(false);
      setReferralForm({ toFacility: "", toClinician: "", reason: "", urgency: "routine" });
      toast.success("Referral drafted");
    },
  });

  const stateMutation = useMutation({
    mutationFn: (payload) => setState({ data: payload }),
    onSuccess: invalidate,
  });

  const diagnoses = data.diagnoses || [];
  const closed = ["completed", "cancelled"].includes(data.encounter.status);

  return (
    <div className="space-y-4">
      <Panel title="Diagnoses" meta={`${diagnoses.length}`}>
        <div className="px-4 py-3">
          {data.capabilities.diagnose ? (
            <DiagnosisSearch encounterId={encounterId} disabled={closed} />
          ) : (
            <p className="text-[11.5px] text-muted-foreground">
              Your role can read diagnoses but not record them.
            </p>
          )}
        </div>

        {diagnoses.length > 0 && (
          <ul className="divide-y divide-border border-t border-border">
            {diagnoses.map((diagnosis) => (
              <li key={diagnosis.id} className="px-4 py-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[12px] font-medium leading-snug">{diagnosis.display}</p>
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-muted-foreground">
                      {diagnosis.coded ? diagnosis.code : "uncoded — HIM review"}
                      {diagnosis.is_problem ? " · problem list" : ""}
                    </p>
                  </div>
                  <StatusPill tone={TYPE_TONE[diagnosis.type] || "neutral"}>
                    {diagnosis.type}
                  </StatusPill>
                </div>
                {data.capabilities.diagnose && !closed && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <SelectField
                      value={diagnosis.type}
                      onChange={(event) =>
                        stateMutation.mutate({ diagnosisId: diagnosis.id, type: event.target.value })
                      }
                      className="h-7 rounded-md border border-input bg-card px-1.5 text-[10.5px]"
                      aria-label="Diagnosis type"
                    >
                      <option value="provisional">Provisional</option>
                      <option value="differential">Differential</option>
                      <option value="final">Final</option>
                    </SelectField>
                    <SelectField
                      value={diagnosis.status}
                      onChange={(event) =>
                        stateMutation.mutate({
                          diagnosisId: diagnosis.id,
                          status: event.target.value,
                        })
                      }
                      className="h-7 rounded-md border border-input bg-card px-1.5 text-[10.5px]"
                      aria-label="Diagnosis status"
                    >
                      <option value="active">Active</option>
                      <option value="chronic">Chronic</option>
                      <option value="resolved">Resolved</option>
                      <option value="entered_in_error">Entered in error</option>
                    </SelectField>
                    <button
                      type="button"
                      onClick={() =>
                        stateMutation.mutate({
                          diagnosisId: diagnosis.id,
                          isProblem: !diagnosis.is_problem,
                        })
                      }
                      className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-primary underline"
                    >
                      {diagnosis.is_problem ? "remove from problems" : "add to problems"}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="px-4 pb-3">
          <ErrorNote error={stateMutation.error} />
        </div>
      </Panel>

      {children}

      <Panel title="Follow-up" meta={`${data.followUps.length}`}>
        {data.followUps.length > 0 && (
          <ul className="divide-y divide-border">
            {data.followUps.map((item) => (
              <li key={item.id} className="flex items-center gap-2 px-4 py-2">
                <CalendarClock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={2} />
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-medium">{item.due_date}</p>
                  <p className="truncate text-[11px] text-muted-foreground">{item.reason}</p>
                </div>
                <StatusPill tone={item.status === "pending" ? "info" : "success"}>
                  {item.status}
                </StatusPill>
              </li>
            ))}
          </ul>
        )}
        {!closed && (
          <div className="space-y-2 border-t border-border px-4 py-3">
            <div className="grid grid-cols-2 gap-2">
              <Field label="Date">
                <input
                  type="date"
                  className={inputClass}
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                />
              </Field>
              <Field label="Reason">
                <input
                  className={inputClass}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Review results"
                />
              </Field>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => followUpMutation.mutate()}
              disabled={!dueDate || reason.trim().length < 3 || followUpMutation.isPending}
            >
              {followUpMutation.isPending ? "Saving…" : "Add follow-up"}
            </Button>
            <ErrorNote error={followUpMutation.error} />
          </div>
        )}
      </Panel>

      <Panel
        title="Referral"
        meta={`${data.referrals.length}`}
        action={
          !closed && (
            <Dialog open={referralOpen} onOpenChange={setReferralOpen}>
              <DialogTrigger asChild>
                <Button size="sm" variant="ghost">
                  <Send className="h-3.5 w-3.5" strokeWidth={2} />
                  Refer
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[90vh] max-w-[520px] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle className="font-heading text-[17px] tracking-[-0.02em]">
                    Draft a referral
                  </DialogTitle>
                  <DialogDescription className="text-[12px] leading-relaxed text-muted-foreground">
                    A referral leaves this facility's record. Only send what the receiving clinician
                    needs, with the patient's knowledge.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-3">
                  <Field label="Refer to (facility)">
                    <input
                      className={inputClass}
                      value={referralForm.toFacility}
                      onChange={(event) =>
                        setReferralForm((p) => ({ ...p, toFacility: event.target.value }))
                      }
                      placeholder="e.g. Lagos University Teaching Hospital"
                    />
                  </Field>
                  <Field label="Clinician or team">
                    <input
                      className={inputClass}
                      value={referralForm.toClinician}
                      onChange={(event) =>
                        setReferralForm((p) => ({ ...p, toClinician: event.target.value }))
                      }
                      placeholder="e.g. Cardiology unit"
                    />
                  </Field>
                  <Field label="Reason">
                    <textarea
                      rows={3}
                      className={inputClass}
                      value={referralForm.reason}
                      onChange={(event) =>
                        setReferralForm((p) => ({ ...p, reason: event.target.value }))
                      }
                    />
                  </Field>
                  <Field label="Urgency">
                    <SelectField
                      className={inputClass}
                      value={referralForm.urgency}
                      onChange={(event) =>
                        setReferralForm((p) => ({ ...p, urgency: event.target.value }))
                      }
                    >
                      <option value="routine">Routine</option>
                      <option value="urgent">Urgent</option>
                      <option value="emergency">Emergency</option>
                    </SelectField>
                  </Field>
                  <ErrorNote error={referralMutation.error} />
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" onClick={() => setReferralOpen(false)}>
                      Cancel
                    </Button>
                    <Button
                      onClick={() => referralMutation.mutate()}
                      disabled={
                        referralForm.toFacility.trim().length < 2 ||
                        referralForm.reason.trim().length < 5 ||
                        referralMutation.isPending
                      }
                    >
                      {referralMutation.isPending ? "Saving…" : "Draft referral"}
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>
          )
        }
      >
        {data.referrals.length === 0 ? (
          <p className="flex items-center gap-1.5 px-4 py-3 text-[11.5px] text-muted-foreground">
            <Stethoscope className="h-3.5 w-3.5" strokeWidth={2} />
            No referral drafted for this visit.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {data.referrals.map((item) => (
              <li key={item.id} className="px-4 py-2">
                <p className="text-[12px] font-medium">{item.to_facility}</p>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {item.urgency} · {item.status} · {formatDateTime(item.created_at_iso)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Documents" meta={`${data.documents.length}`}>
        <DocumentPanel encounterId={encounterId} documents={data.documents} />
      </Panel>
    </div>
  );
}