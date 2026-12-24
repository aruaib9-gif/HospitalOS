"use client";

import PageHeader from "@/components/ui-kit/PageHeader";
import PlatformSettingsForm from "@/components/platform/PlatformSettingsForm";
import PlatformAdminsPanel from "@/components/platform/PlatformAdminsPanel";
import IntegrationEndpointsPanel from "@/components/platform/IntegrationEndpointsPanel";


function PlatformSettings() {
  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-6 px-5 py-7">
      <PageHeader
        eyebrow="Operator console"
        title="Platform settings"
        description="How every new facility is provisioned, in one place. Plans, modules and prices live on the Plans page; per-facility setup lives on each facility."
      />
      <PlatformSettingsForm />
      <div className="grid gap-5 lg:grid-cols-2">
        <PlatformAdminsPanel />
        <IntegrationEndpointsPanel />
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Platform settings · HospitalOS</title>
      <PlatformSettings />
    </>
  );
}
