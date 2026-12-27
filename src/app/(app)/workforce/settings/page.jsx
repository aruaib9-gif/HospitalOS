"use client";

import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import DepartmentRosterPanel from "@/components/workforce/DepartmentRosterPanel";
import ShiftPanel from "@/components/workforce/ShiftPanel";
import FatiguePanel from "@/components/workforce/FatiguePanel";
import HolidayPanel from "@/components/workforce/HolidayPanel";
import { useWorkforceSettings } from "@/lib/hospital/workforceQueries";


function WorkforceSettingsPage() {
  const { data, isLoading, error } = useWorkforceSettings();

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Workforce setup"
        title="Departments, shifts & rules"
        description="Everything the roster is checked against lives here: each department's needs, shift patterns, the minimum staffing and skill mix, the fatigue limits and the public holidays."
      />
      <ErrorNote error={error} />

      {error && !data ? null : isLoading ? (
        <p className="py-10 text-center text-[12px] text-muted-foreground">Loading setup…</p>
      ) : (
        <div className="space-y-5">
          <Panel title="Departments" meta={`${data.units.length}`}>
            <DepartmentRosterPanel departments={data.units} staff={data.staff} />
          </Panel>

          <Panel title="Shift patterns & minimum staffing">
            <ShiftPanel units={data.units} templates={data.templates} requirements={data.requirements} />
          </Panel>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Licence & fatigue policy">
              <FatiguePanel setting={data.setting} />
            </Panel>
            <Panel title="Public holidays" meta="nights & weekends are tracked">
              <HolidayPanel holidays={data.holidays} today={data.today} />
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Workforce setup — HospitalOS</title>
      <WorkforceSettingsPage />
    </>
  );
}
