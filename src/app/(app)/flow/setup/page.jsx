"use client";

import ErrorNote from "@/components/ui-kit/ErrorNote";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import PointsPanel from "@/components/flow/PointsPanel";
import RulesForm from "@/components/flow/RulesForm";
import ScreensPanel from "@/components/flow/ScreensPanel";
import { useFlowSetup } from "@/lib/hospital/flowQueries";

function SetupPage() {
  const { data, isLoading, error } = useFlowSetup();
  return (
    <div className="mx-auto w-full max-w-[900px] space-y-5 px-4 py-6 sm:px-6 lg:py-9">
      <PageHeader title="Rooms and queue rules" description="Where patients are seen, what the waiting area shows and who goes first." />
      <ErrorNote error={error} />
      {isLoading && <div className="h-48 animate-pulse rounded-xl bg-muted" />}
      {data && (
        <>
          <PointsPanel setup={data} />
          <ScreensPanel setup={data} />
          <RulesForm setup={data} />
          <Panel title="Visit types">
            <ul className="divide-y divide-border">
              {data.templates.map((t) => (
                <li key={t.id} className="px-5 py-3">
                  <p className="text-[13.5px] font-medium">{t.name}</p>
                  <p className="text-[12.5px] text-muted-foreground">{t.description}</p>
                  <p className="mt-1 text-[12.5px]">{t.steps.map((s) => s.label).join(", ")}</p>
                </li>
              ))}
            </ul>
          </Panel>
        </>
      )}
    </div>
  );
}

export default SetupPage;
