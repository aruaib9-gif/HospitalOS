"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { CalendarPlus, Stethoscope } from "lucide-react";
import { toast } from "sonner";
import { retireSchedule } from "@/lib/hospital/clinics";
import { useClinics } from "@/lib/hospital/queries";
import { refreshSetup } from "@/lib/hospital/refresh";
import StatusPill from "@/components/ui-kit/StatusPill";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import ClinicDialog from "@/components/admin/ClinicDialog";
import ScheduleDialog from "@/components/admin/ScheduleDialog";


const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function ClinicsPage() {
  const { data, isLoading, error } = useClinics();
  const queryClient = useQueryClient();
  const retire = useAction(retireSchedule);

  const mutation = useMutation({
    mutationFn: (scheduleId) => retire({ data: { scheduleId } }),
    onSuccess: () => {
      refreshSetup(queryClient);
      toast.success("Session retired");
    },
  });

  const clinics = data?.clinics || [];
  const schedules = data?.schedules || [];
  const clinicians = data?.clinicians || [];
  const departments = data?.departments || [];

  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Administration"
        title="Clinics & sessions"
        description="A clinic gives the queue its ticket prefix. A session makes slots bookable on a weekday, on dates the doctor is on the published roster."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ClinicDialog
              departments={departments}
              trigger={
                <Button variant="outline">
                  <Stethoscope className="h-3.5 w-3.5" strokeWidth={2} />
                  Add clinic
                </Button>
              }
            />
            {clinics.length > 0 && (
              <ScheduleDialog
                clinics={clinics}
                clinicians={clinicians}
                trigger={
                  <Button>
                    <CalendarPlus className="h-3.5 w-3.5" strokeWidth={2} />
                    Add session
                  </Button>
                }
              />
            )}
          </div>
        }
      />

      {(error || mutation.error) && (
        <div className="mt-4">
          <ErrorNote error={error || mutation.error} />
        </div>
      )}

      {isLoading ? (
        <div className="mt-6 space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="h-32 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
      ) : clinics.length === 0 ? (
        <Panel className="mt-6">
          <Empty
            title="No clinics yet"
            hint="Add the general outpatient clinic first — check-in needs somewhere to send the patient."
            icon={Stethoscope}
          />
        </Panel>
      ) : (
        <div className="mt-6 space-y-4">
          {clinics.map((clinic) => {
            const clinicSessions = schedules
              .filter((s) => s.clinic_id === clinic.id && s.status !== "inactive")
              .sort((a, b) => a.weekday - b.weekday || String(a.start_time).localeCompare(String(b.start_time)));

            return (
              <Panel
                key={clinic.id}
                title={clinic.name}
                meta={`${clinic.code} · ${clinic.department || "no department"} · ${clinic.status}`}
                action={
                  <div className="flex items-center gap-1.5">
                    <ScheduleDialog
                      clinics={clinics}
                      clinicians={clinicians}
                      defaultClinicId={clinic.id}
                      trigger={
                        <Button size="sm" variant="ghost">
                          Add session
                        </Button>
                      }
                    />
                    <ClinicDialog
                      clinic={clinic}
                      departments={departments}
                      trigger={
                        <Button size="sm" variant="ghost">
                          Edit
                        </Button>
                      }
                    />
                  </div>
                }
              >
                {clinicSessions.length === 0 ? (
                  <p className="px-5 py-4 text-[11.5px] text-muted-foreground">
                    No sessions yet, so nothing can be booked into this clinic.
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {clinicSessions.map((session) => (
                      <li key={session.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
                        <span className="w-[92px] shrink-0 font-mono text-[10.5px] uppercase tracking-wide text-muted-foreground">
                          {WEEKDAYS[session.weekday]}
                        </span>
                        <span className="w-[110px] shrink-0 font-mono text-[11.5px] tnum">
                          {session.start_time}–{session.end_time}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[12.5px]">
                          {session.clinician_name || "Clinician"}
                        </span>
                        {!session.rostered && <StatusPill tone="warning">Not on the roster, closed to bookings</StatusPill>}
                        <span className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                          {session.slot_minutes} min · cap {session.capacity}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={mutation.isPending}
                          onClick={() => mutation.mutate(session.id)}
                        >
                          Retire
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            );
          })}
        </div>
      )}

      {clinicians.length === 0 && clinics.length > 0 && (
        <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
          No clinician holds a doctor or nurse role yet, so sessions cannot be created. Invite them
          under Staff &amp; roles first.
        </p>
      )}
    </div>
  );
}

export default ClinicsPage;
