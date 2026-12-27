"use client";

import ServiceRulesForm from "@/components/portal-desk/service/ServiceRulesForm";
import TeamsPanel from "@/components/portal-desk/service/TeamsPanel";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PageHeader from "@/components/ui-kit/PageHeader";
import { useServiceRules } from "@/lib/portal/useService";

function ServiceRulesPage() {
  const { data, error } = useServiceRules();
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-5 py-8 lg:py-10">
      <PageHeader title="Message teams" description="Who answers patients, and what you promise them." />
      <ErrorNote error={error} />
      {!data && !error && <div className="h-64 animate-pulse rounded-xl bg-muted" />}
      {data && !data.rules.emergency_phone && !data.tenant_phone && <p className="rounded-xl bg-muted px-4 py-3 text-[13px]">Add an emergency number below. Patients cannot send messages without one.</p>}
      {data && <TeamsPanel teams={data.teams} staff={data.staff} />}
      {data && <ServiceRulesForm rules={data.rules} phone={data.tenant_phone} staff={data.staff} />}
    </div>
  );
}

export default ServiceRulesPage;
