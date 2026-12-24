"use client";

import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useTimeline } from "@/lib/hospital/queries";
import { ageFrom } from "@/lib/hospital/format";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Timeline from "@/components/consult/Timeline";


function PatientTimeline() {
  const { patientId } = useParams();
  const { data, isLoading, error } = useTimeline(patientId);

  return (
    <div className="mx-auto w-full max-w-[900px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <Link
        href={`/patients/${patientId}`}
        className="mb-4 inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3 w-3" strokeWidth={2} />
        Patient chart
      </Link>

      <PageHeader
        eyebrow="Longitudinal record"
        title={data?.banner?.name || "Timeline"}
        description={
          data?.banner
            ? `${data.banner.mrn} · ${ageFrom(data.banner.birth_date) ?? "—"} yrs · every visit, note, result and document in one line`
            : "Every visit, note, result and document in one line"
        }
      />

      {error && (
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
      )}

      {data?.locked ? (
        <Panel className="mt-6" title="Not available">
          <p className="px-5 py-5 text-[12.5px] leading-relaxed text-muted-foreground">
            {data.locked === "restricted"
              ? "This record is restricted. Break-glass access is requested from the patient chart."
              : "You have no care relationship with this patient, so the timeline stays hidden. Ask the assigned clinician, or use break-glass access with a stated reason."}
          </p>
        </Panel>
      ) : (
        <Panel className="mt-6" title="Record" meta={isLoading ? "loading" : `${data?.items?.length || 0} events`}>
          {isLoading ? (
            <div className="space-y-3 p-5">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded-lg bg-muted" />
              ))}
            </div>
          ) : (
            <Timeline items={data.items} />
          )}
        </Panel>
      )}
    </div>
  );
}

export default PatientTimeline;
