"use client";

import { useParams } from "next/navigation";
import Link from "next/link";
import { AlertCircle, ArrowLeft, Play } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import BreakGlassPanel from "@/components/patient/BreakGlassPanel";
import StartEncounterDialog from "@/components/patient/StartEncounterDialog";
import AmendmentsPanel from "@/components/portal-desk/service/AmendmentsPanel";
import { usePatient, useWorkspace } from "@/lib/hospital/queries";
import { ageFrom, formatDateTime } from "@/lib/hospital/format";


const STATUS_TONE = {
  waiting: "warning",
  in_consultation: "info",
  awaiting_results: "primary",
  completed: "success",
  cancelled: "neutral",
};

const FLAG_TONE = {
  normal: "success",
  high: "warning",
  low: "warning",
  critical_low: "danger",
  critical_high: "danger",
};

function VitalsRow({ label, value, unit }) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-border py-1.5 last:border-0">
      <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
        {label}
      </span>
      <span className="font-mono text-[12px] text-foreground tnum">
        {value ?? "—"}
        {value && unit ? ` ${unit}` : ""}
      </span>
    </div>
  );
}

function PatientChart() {
  const { patientId } = useParams();
  const { data, isLoading, error } = usePatient(patientId);
  const readsRecord = !!useWorkspace().data?.permissions?.includes("emr.view");

  if (data?.restrictedBlocked) {
    return <BreakGlassPanel patientId={patientId} />;
  }

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-[1280px] px-4 py-9">
        <div className="h-8 w-64 animate-pulse rounded bg-muted" />
        <div className="mt-6 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          <div className="h-72 animate-pulse rounded-xl bg-muted" />
          <div className="h-72 animate-pulse rounded-xl bg-muted" />
        </div>
      </div>
    );
  }

  if (error || !data?.patient) {
    return (
      <div className="mx-auto w-full max-w-[720px] px-4 py-9">
        <ErrorNote error={error || new Error("Patient record not available.")} />
        <Link href="/patients" className="mt-4 inline-block text-[12.5px] text-primary underline">
          Back to registry
        </Link>
      </div>
    );
  }

  const { patient, encounters, diagnoses, labOrders, drugOrders, notes, breakGlass } = data;
  const latest = encounters[0];
  const vitals = latest?.vitals || {};
  const signedNotes = notes.filter((n) => n.status === "signed");

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <Link
        href="/patients"
        className="mb-5 inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3 w-3" strokeWidth={2} />
        Registry
      </Link>

      <PageHeader
        eyebrow={`${patient.mrn} · ${(patient.payer_type || "self_pay").replace(/_/g, " ")}`}
        title={`${patient.given_name} ${patient.family_name}`}
        actions={
          <StartEncounterDialog
            patientId={patient.id}
            trigger={
              <Button>
                <Play className="h-3.5 w-3.5" strokeWidth={2} />
                Start encounter
              </Button>
            }
          />
        }
      >
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <StatusPill tone="neutral">
            {ageFrom(patient.birth_date) ?? "—"} yrs · {patient.sex || "unknown"}
          </StatusPill>
          <StatusPill tone="neutral">{patient.phone || "No phone"}</StatusPill>
          {patient.blood_group && <StatusPill tone="neutral">Blood {patient.blood_group}</StatusPill>}
          {patient.restricted && <StatusPill tone="danger">Restricted</StatusPill>}
          {breakGlass && <StatusPill tone="danger">Break-glass session</StatusPill>}
        </div>
      </PageHeader>

      {(patient.allergies || []).length > 0 && (
        <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-[hsl(var(--critical))]/25 bg-[hsl(var(--critical))]/[0.06] px-3.5 py-2.5">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[hsl(var(--critical))]" strokeWidth={2} />
          <p className="text-[12px] leading-relaxed text-[hsl(var(--critical))]">
            <span className="font-medium">Allergies:</span> {patient.allergies.join(", ")}
          </p>
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <div className="flex flex-col gap-4">
          {readsRecord && <AmendmentsPanel patientId={patientId} />}
          <Panel title="Encounters" meta={`${encounters.length}`}>
            {encounters.length === 0 ? (
              <Empty title="No encounters yet" hint="Start an encounter to begin clinical documentation." />
            ) : (
              <ul className="divide-y divide-border">
                {encounters.map((enc) => (
                  <li key={enc.id}>
                    <Link
                      href={`/encounters/${enc.id}`}
                      className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-muted/60"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-medium text-foreground">
                          {enc.chief_complaint || "No complaint recorded"}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                          {formatDateTime(enc.started_at)} · {enc.type.replace(/_/g, " ")} ·{" "}
                          {enc.clinician_name || "—"}
                        </p>
                      </div>
                      <StatusPill tone={STATUS_TONE[enc.status] || "neutral"}>
                        {enc.status.replace(/_/g, " ")}
                      </StatusPill>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Diagnoses" meta={`${diagnoses.length} coded`}>
            {diagnoses.length === 0 ? (
              <Empty title="No diagnoses recorded" hint="Diagnoses are coded in ICD-10 during consultation." />
            ) : (
              <ul className="divide-y divide-border">
                {diagnoses.map((d) => (
                  <li key={d.id} className="flex items-center gap-3 px-5 py-2.5">
                    <span className="w-[64px] shrink-0 font-mono text-[11px] text-foreground">
                      {d.code}
                    </span>
                    <span className="min-w-0 flex-1 text-[12.5px] text-foreground">{d.display}</span>
                    <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                      {d.certainty} · {d.category}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Signed notes" meta={`${signedNotes.length}`}>
            {signedNotes.length === 0 ? (
              <Empty title="No signed notes" hint="Notes become part of the legal record once signed." />
            ) : (
              <ul className="divide-y divide-border">
                {signedNotes.map((n) => (
                  <li key={n.id} className="px-5 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                        {n.note_type} · {n.author_name} · {formatDateTime(n.signed_at)}
                      </p>
                      {n.amendment_of && <StatusPill tone="warning">amendment</StatusPill>}
                    </div>
                    <p className="mt-1.5 line-clamp-3 text-[12.5px] leading-relaxed text-muted-foreground">
                      {[n.subjective, n.objective, n.assessment, n.plan].filter(Boolean).join(" · ")}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="flex flex-col gap-4">
          <Panel title="Latest vitals" meta={latest?.vitals_recorded_at ? formatDateTime(latest.vitals_recorded_at) : "none"}>
            <div className="px-5 py-3">
              <VitalsRow label="Temp" value={vitals.temperature_c} unit="°C" />
              <VitalsRow
                label="BP"
                value={vitals.systolic && vitals.diastolic ? `${vitals.systolic}/${vitals.diastolic}` : null}
                unit="mmHg"
              />
              <VitalsRow label="Pulse" value={vitals.pulse} unit="bpm" />
              <VitalsRow label="Resp" value={vitals.respiratory_rate} unit="/min" />
              <VitalsRow label="SpO₂" value={vitals.spo2} unit="%" />
              <VitalsRow label="Weight" value={vitals.weight_kg} unit="kg" />
              <VitalsRow label="Pain" value={vitals.pain_score} unit="/10" />
            </div>
          </Panel>

          <Panel title="Laboratory" meta={`${labOrders.length}`}>
            {labOrders.length === 0 ? (
              <Empty title="No investigations" />
            ) : (
              <ul className="divide-y divide-border">
                {labOrders.slice(0, 6).map((o) => (
                  <li key={o.id} className="flex items-center gap-2 px-5 py-2.5">
                    <span className="min-w-0 flex-1 text-[12px] text-foreground">{o.test_name}</span>
                    <span className="font-mono text-[11px] text-foreground tnum">
                      {o.result_value || "—"} {o.result_unit || ""}
                    </span>
                    <StatusPill tone={FLAG_TONE[o.result_flag] || "neutral"}>
                      {o.result_flag || o.status}
                    </StatusPill>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Prescriptions" meta={`${drugOrders.length}`}>
            {drugOrders.length === 0 ? (
              <Empty title="No prescriptions" />
            ) : (
              <ul className="divide-y divide-border">
                {drugOrders.slice(0, 6).map((o) => (
                  <li key={o.id} className="px-5 py-2.5">
                    <p className="text-[12px] font-medium text-foreground">{o.drug_name}</p>
                    <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                      {o.dose} {o.route} {o.frequency} · {o.duration_days}d · {o.status}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

export default PatientChart;
