"use client";

import { BadgeCheck } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import LabNav from "@/components/lab/LabNav";
import ValidationRow from "@/components/lab/ValidationRow";
import { useLabAlerts, useLabValidation } from "@/lib/hospital/queries";


function ValidationPage() {
  const { data, isLoading, error } = useLabValidation();
  const alerts = useLabAlerts();
  const toValidate = data?.toValidate || [];
  const toRelease = data?.toRelease || [];

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Diagnostics"
        title="Validation & release"
        description="Technical validation needs a valid professional licence, and a second scientist when the rule is on. Release puts the result in the record and raises a critical alert where needed."
      />

      <div className="mt-5">
        <LabNav alerts={alerts.data?.open_count || 0} />
      </div>

      {error && (
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
      )}

      {data?.licence && !data.licence.ok && (
        <p className="mt-4 rounded-lg border border-[hsl(var(--critical))]/25 bg-[hsl(var(--critical))]/[0.06] px-3.5 py-2.5 text-[11.5px] leading-relaxed text-[hsl(var(--critical))]">
          {data.licence.message}
        </p>
      )}

      <div className="mt-4 flex flex-col gap-4">
        <Panel title="Awaiting technical validation" meta={`${toValidate.length}`}>
          {isLoading ? (
            <div className="space-y-3 p-5">
              {[0, 1].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded-lg bg-muted" />
              ))}
            </div>
          ) : toValidate.length === 0 ? (
            <Empty title="Nothing to validate" hint="Entered results appear here." />
          ) : (
            <ul className="divide-y divide-border">
              {toValidate.map((order) => (
                <ValidationRow
                  key={order.id}
                  order={order}
                  stage="validate"
                  policy={data?.policy}
                  licence={data?.licence}
                />
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Validated — awaiting release" meta={`${toRelease.length}`}>
          {toRelease.length === 0 ? (
            <Empty title="Nothing waiting for release" />
          ) : (
            <ul className="divide-y divide-border">
              {toRelease.map((order) => (
                <ValidationRow
                  key={order.id}
                  order={order}
                  stage="release"
                  policy={data?.policy}
                  licence={data?.licence}
                />
              ))}
            </ul>
          )}
        </Panel>

        <p className="flex items-start gap-2 px-1 text-[11px] leading-relaxed text-muted-foreground">
          <BadgeCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          Released results are never deleted. A correction creates a new version and re-notifies the
          ordering clinician.
        </p>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Result validation · HospitalOS</title>
      <ValidationPage />
    </>
  );
}
