"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { CalendarPlus, Ticket, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { checkIn, setAppointmentStatus } from "@/lib/hospital/appointments";
import { useReceptionBoard } from "@/lib/hospital/queries";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import Stat from "@/components/ui-kit/Stat";
import AppointmentRow from "@/components/queue/AppointmentRow";
import QueueTicketRow from "@/components/queue/QueueTicketRow";
import BookAppointmentDialog from "@/components/queue/BookAppointmentDialog";
import PatientsToMove from "@/components/queue/PatientsToMove";
import WalkInDialog from "@/components/queue/WalkInDialog";


const todayKey = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });

function ReceptionBoard() {
  const [date, setDate] = useState(todayKey());
  const { data, isLoading, error } = useReceptionBoard(date);
  const queryClient = useQueryClient();
  const checkInFn = useAction(checkIn);
  const statusFn = useAction(setAppointmentStatus);

  const mutation = useMutation({
    mutationFn: async ({ appointment, action }) => {
      if (action === "checkin") {
        return checkInFn({
          data: { appointmentId: appointment.id, clientRef: `ci-${appointment.id}` },
        });
      }
      return statusFn({
        data: {
          appointmentId: appointment.id,
          status: action === "no_show" ? "no_show" : "cancelled",
          reason: { no_show: "Did not attend", doctor_away: "The doctor is on leave" }[action] || "Cancelled at the reception desk",
        },
      });
    },
    onSuccess: (result, variables) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "reception"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "queue"] });
      if (variables.action === "checkin") {
        toast.success(
          result.existing
            ? `Already in the queue: ${result.ticket.ticket_number}`
            : `${result.ticket.ticket_number} issued`,
        );
      } else {
        toast.success(variables.action === "no_show" ? "Marked as no show" : "Appointment cancelled");
      }
    },
  });

  const clinics = data?.clinics || [];
  const appointments = data?.appointments || [];
  const tickets = data?.tickets || [];
  const openAppointments = appointments.filter(
    (a) => a.status === "booked" || a.status === "confirmed" || a.status === "arrived",
  );

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Outpatient"
        title="Reception"
        description="Book, check in and issue queue tickets. Reception sees queue position and status only — never the clinical record."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className="h-9 rounded-lg border border-input bg-card px-2.5 text-[12.5px]"
              aria-label="Board date"
            />
            <WalkInDialog
              clinics={clinics}
              trigger={
                <Button variant="outline">
                  <UserPlus className="h-3.5 w-3.5" strokeWidth={2} />
                  Walk-in
                </Button>
              }
            />
            <BookAppointmentDialog
              clinics={clinics}
              trigger={
                <Button>
                  <CalendarPlus className="h-3.5 w-3.5" strokeWidth={2} />
                  Book
                </Button>
              }
            />
          </div>
        }
      />

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Booked" value={data?.counts?.booked ?? 0} hint="Still expected today" />
        <Stat label="Arrived" value={data?.counts?.arrived ?? 0} hint="Checked in from a booking" />
        <Stat label="In the queue" value={data?.counts?.waiting ?? 0} hint="Waiting triage or doctor" tone="warning" />
        <Stat label="Walk-ins" value={data?.counts?.walk_in ?? 0} hint="No appointment" />
      </div>

      {error && (
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
      )}
      {mutation.error && (
        <div className="mt-4">
          <ErrorNote error={mutation.error} />
        </div>
      )}

      <PatientsToMove
        rows={data?.to_move || []}
        total={data?.to_move_count || 0}
        clinics={clinics}
        busy={mutation.isPending}
        onCancel={(appointment) => mutation.mutate({ appointment, action: "doctor_away" })}
      />

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Panel title="Appointments" meta={`${appointments.length} on ${date}`}>
          {isLoading ? (
            <div className="space-y-3 p-5">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-11 animate-pulse rounded-lg bg-muted" />
              ))}
            </div>
          ) : appointments.length === 0 ? (
            <Empty
              title="No appointments on this date"
              hint="Book one, or register the patient as a walk-in."
              icon={CalendarPlus}
            />
          ) : (
            <ul className="divide-y divide-border">
              {appointments.map((appointment) => (
                <AppointmentRow
                  key={appointment.id}
                  appointment={appointment}
                  busy={mutation.isPending}
                  onStatus={(a, action) => mutation.mutate({ appointment: a, action })}
                />
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Queue" meta={`${tickets.length} tickets`}>
          {isLoading ? (
            <div className="space-y-3 p-5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-10 animate-pulse rounded-lg bg-muted" />
              ))}
            </div>
          ) : tickets.length === 0 ? (
            <Empty title="Nobody in the queue" hint="Tickets appear as patients check in." icon={Ticket} />
          ) : (
            <ul className="divide-y divide-border">
              {tickets.map((ticket) => (
                <QueueTicketRow key={ticket.id} ticket={ticket} />
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {openAppointments.length > 0 && (
        <p className="mt-3 text-[11px] text-muted-foreground">
          {openAppointments.length} appointment{openAppointments.length === 1 ? "" : "s"} still open on
          this board.
        </p>
      )}
    </div>
  );
}

export default ReceptionBoard;
