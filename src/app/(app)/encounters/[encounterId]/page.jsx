"use client";

import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Lock, ShieldAlert } from "lucide-react";
import { useConsultation } from "@/lib/hospital/queries";
import { formatDateTime } from "@/lib/hospital/format";
import Panel from "@/components/ui-kit/Panel";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PatientBanner from "@/components/consult/PatientBanner";
import SummaryPane from "@/components/consult/SummaryPane";
import NoteEditor from "@/components/consult/NoteEditor";
import SignedNotes from "@/components/consult/SignedNotes";
import PlanPane from "@/components/consult/PlanPane";
import TabWarning from "@/components/consult/TabWarning";
import AmendmentsPanel from "@/components/portal-desk/service/AmendmentsPanel";
import PatientDocumentsPanel from "@/components/portal-desk/PatientDocumentsPanel";
import LabOrderPanel from "@/components/encounter/LabOrderPanel";
import ImagingRequestPanel from "@/components/imaging/ImagingRequestPanel";
import PrescriptionPanel from "@/components/encounter/PrescriptionPanel";


function Skeleton() {
  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 py-6 sm:px-6 lg:px-9">
      <div className="h-6 w-64 animate-pulse rounded bg-muted" />
      <div className="mt-4 grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)_340px]">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-[420px] animate-pulse rounded-xl bg-muted" />
        ))}
      </div>
    </div>
  );
}

function LockedState({ data }) {
  const restricted = data.locked === "restricted";
  return (
    <div className="mx-auto w-full max-w-[720px] px-4 py-9">
      <PatientBanner banner={data.banner} encounter={data.encounter} />
      <Panel className="mt-6" title={restricted ? "Restricted record" : "No care relationship"}>
        <div className="flex items-start gap-3 px-5 py-5">
          {restricted ? (
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[hsl(var(--critical))]" strokeWidth={2} />
          ) : (
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-[hsl(var(--warning))]" strokeWidth={2} />
          )}
          <div>
            <p className="text-[13px] leading-relaxed">{data.message}</p>
            <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">
              The clinical summary, note and results stay hidden. {restricted
                ? "Request break-glass access from the patient chart: it needs a stated reason, expires automatically, and alerts the privacy officer."
                : "Ask the assigned clinician to take over, or have the encounter assigned to you."}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {data.banner && (
                <Link
                  href={`/patients/${data.banner.id}`}
                  className="rounded-lg border border-border px-3 py-1.5 text-[12.5px] font-medium hover:bg-muted"
                >
                  Open patient chart
                </Link>
              )}
              <Link
                href="/queue"
                className="text-[12.5px] text-muted-foreground hover:text-foreground"
              >
                Back to queue
              </Link>
            </div>
          </div>
        </div>
      </Panel>
    </div>
  );
}

function ConsultationWorkspace() {
  const { encounterId } = useParams();
  const { data, isLoading, error } = useConsultation(encounterId);

  if (isLoading) return <Skeleton />;

  if (error || !data) {
    return (
      <div className="mx-auto w-full max-w-[720px] px-4 py-9">
        <ErrorNote error={error || new Error("This encounter is not available to you.")} />
        <Link href="/queue" className="mt-4 inline-block text-[12.5px] text-primary underline">
          Back to queue
        </Link>
      </div>
    );
  }

  if (data.locked) return <LockedState data={data} />;

  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 pb-10 pt-4 sm:px-6 lg:px-9">
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <Link
          href="/queue"
          className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3 w-3" strokeWidth={2} />
          Queue
        </Link>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          {String(data.encounter.type).replace(/_/g, " ")} · opened{" "}
          {formatDateTime(data.encounter.started_at)} · {data.careBasis}
        </span>
      </div>

      <PatientBanner
        banner={data.banner}
        encounter={data.encounter}
        allergies={data.allergies}
        breakGlass={data.access.breakGlass}
      />

      <div className="mt-3">
        <TabWarning patientId={data.patient.id} patientName={data.banner.name} />
      </div>

      {data.encounter.chief_complaint && (
        <p className="mb-3 text-[12.5px] leading-relaxed text-foreground">
          <span className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
            Presented with{" "}
          </span>
          {data.encounter.chief_complaint}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <SummaryPane data={data} />
        </div>

        <div className="space-y-4">
          <NoteEditor data={data} encounterId={encounterId} />
          <SignedNotes data={data} encounterId={encounterId} />
          <AmendmentsPanel patientId={data.encounter.patient_id} encounterId={encounterId} />
        </div>

        <div className="space-y-4">
          <PlanPane data={data} encounterId={encounterId}>
            {data.capabilities.order && (
              <LabOrderPanel
                encounterId={encounterId}
                patientId={data.patient.id}
                orders={data.labOrders}
              />
            )}
            {data.capabilities.orderImaging && (
              <ImagingRequestPanel
                encounterId={encounterId}
                patient={data.patient}
                orders={data.imagingOrders}
              />
            )}
            {data.capabilities.prescribe && (
              <PrescriptionPanel
                encounterId={encounterId}
                orders={data.drugOrders}
                encounter={data.encounter}
                patient={data.patient}
                allergies={(data.allergies.items || [])
                  .filter((a) => !a.nka)
                  .map((a) => a.substance)}
              />
            )}
          </PlanPane>
          <PatientDocumentsPanel encounterId={encounterId} />
        </div>
      </div>
    </div>
  );
}

export default ConsultationWorkspace;
