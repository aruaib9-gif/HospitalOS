"use client";

import PortalRulesForm from "@/components/portal-desk/PortalRulesForm";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PageHeader from "@/components/ui-kit/PageHeader";
import { usePortalRules } from "@/lib/portal/usePortal";

function PortalRulesPage() {
  const { data, error } = usePortalRules();
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-5 py-8 lg:py-10">
      <PageHeader title="Portal rules" description="What patients, parents and carers may see at your hospital." />
      <ErrorNote error={error} />
      {!data && !error && <div className="h-64 animate-pulse rounded-xl bg-muted" />}
      {data && <PortalRulesForm setup={data} />}
    </div>
  );
}

export default PortalRulesPage;
