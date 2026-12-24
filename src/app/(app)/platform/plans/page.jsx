"use client";

import PageHeader from "@/components/ui-kit/PageHeader";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PlanCard from "@/components/platform/PlanCard";
import ModuleCatalogue from "@/components/platform/ModuleCatalogue";
import MetricsStrip from "@/components/platform/MetricsStrip";
import PaymentEventsPanel from "@/components/platform/PaymentEventsPanel";
import { usePlans } from "@/lib/hospital/queries";


function PlansPage() {
  const { data, isLoading, error } = usePlans();
  const plans = data?.items || [];
  const registry = data?.registry || [];

  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-6 px-5 py-7">
      <PageHeader
        eyebrow="Operator console"
        title="Plans & pricing"
        description="Modules, plans and prices are data: change them here and every facility follows on its next request. Records are never hidden by a plan change."
      />

      <MetricsStrip />

      {isLoading ? (
        <p className="text-[12.5px] text-muted-foreground">Loading plans…</p>
      ) : error ? (
        <ErrorNote error={error} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {plans.map((plan) => (
            <PlanCard key={plan.key} plan={plan} registry={registry} />
          ))}
        </div>
      )}

      <ModuleCatalogue />

      <PaymentEventsPanel />

      <p className="text-[11.5px] leading-relaxed text-muted-foreground">
        Module entitlement is enforced server-side on every request: a module the plan does not include
        is refused even when a role holds its permissions. Adding a module never deletes a record;
        removing one only stops new work in it.
      </p>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Plans & pricing · HospitalOS</title>
      <PlansPage />
    </>
  );
}
