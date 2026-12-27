"use client";

import ReleaseRulesForm from "@/components/portal-desk/ReleaseRulesForm";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PageHeader from "@/components/ui-kit/PageHeader";
import { useReleaseRules } from "@/lib/portal/usePortal";

function ResultRulesPage() {
  const { data, error } = useReleaseRules();
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-5 py-8 lg:py-10">
      <PageHeader title="Result rules" description="Which results patients see by themselves, and which a clinician shares first." />
      <ErrorNote error={error} />
      {!data && !error && <div className="h-64 animate-pulse rounded-xl bg-muted" />}
      {data && <ReleaseRulesForm setup={data} />}
    </div>
  );
}

export default ResultRulesPage;
