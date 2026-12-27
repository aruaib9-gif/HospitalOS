"use client";

import { useState } from "react";
import { Users } from "lucide-react";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import StatusPill from "@/components/ui-kit/StatusPill";
import AlertList from "@/components/flow/AlertList";
import JourneyDialog from "@/components/flow/JourneyDialog";
import LiveBadge from "@/components/flow/LiveBadge";
import StepChip from "@/components/flow/StepChip";
import StepDialog from "@/components/flow/StepDialog";
import { SERVICE_TYPES, rangeText } from "@/lib/hospital/flowCore";
import { useJourneyBoard } from "@/lib/hospital/flowQueries";
import { waitLabel } from "@/lib/hospital/format";
import SelectField from "@/components/ui/select-field";

const selectClass = "h-9 rounded-lg border border-input bg-card px-2.5 text-[12.5px]";

function BoardPage() {
  const { data, isLoading, error, live } = useJourneyBoard();
  const [area, setArea] = useState("");
  const [show, setShow] = useState("active");
  const [step, setStep] = useState(null);
  const [rowId, setRowId] = useState("");
  const [dragged, setDragged] = useState(null);

  const rows = (data?.rows || []).filter(
    (r) => (show === "all" || r.status === "active") && (!area || r.steps.some((s) => s.service_type === area && ["ready", "called", "in_service", "blocked"].includes(s.state))),
  );
  const selected = data?.rows.find((r) => r.id === rowId);

  return (
    <div className="mx-auto w-full max-w-[1280px] space-y-5 px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        title="Journey board"
        description="Everyone in the building, where they are and what is holding them. Drag a waiting step to a room to move it."
        actions={
          <>
            <LiveBadge live={live} />
            <SelectField className={selectClass} value={area} onChange={(e) => setArea(e.target.value)} aria-label="Area">
              <option value="">All areas</option>
              {Object.entries(SERVICE_TYPES).map(([key, t]) => (
                <option key={key} value={key}>
                  {t.label}
                </option>
              ))}
            </SelectField>
            <SelectField className={selectClass} value={show} onChange={(e) => setShow(e.target.value)} aria-label="Visits shown">
              <option value="active">In the building</option>
              <option value="all">All today</option>
            </SelectField>
          </>
        }
      />
      {!data && <ErrorNote error={error} />}
      {data && <AlertList alerts={data.alerts} audience="reception" />}

      {dragged && (
        <div className="sticky top-14 z-10 flex flex-wrap gap-2 rounded-xl border border-primary bg-card p-3">
          {dragged.step.rooms.map((room) => (
            <div
              key={room.id}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                setStep({ ...dragged, roomId: room.id });
                setDragged(null);
              }}
              className="rounded-lg border border-dashed border-primary px-5 py-4 text-[13px] font-medium"
            >
              {room.name}
            </div>
          ))}
        </div>
      )}

      <Panel title="Patients" meta={`${rows.length}`}>
        {isLoading ? (
          <div className="h-40 animate-pulse bg-muted" />
        ) : !rows.length ? (
          <Empty icon={Users} title="No patients to show" hint="Patients appear here when reception checks them in." />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((r) => (
              <li key={r.id} className="grid gap-3 px-5 py-3.5 lg:grid-cols-[220px_1fr_130px]">
                <button type="button" className="min-w-0 text-left" onClick={() => setRowId(r.id)} disabled={r.status !== "active"}>
                  <span className="font-mono text-[13px] font-medium tnum">{r.ticket_number}</span>
                  <span className="block truncate text-[13.5px] font-medium">{r.name}</span>
                  <span className="block text-[12px] text-muted-foreground">{r.mrn}</span>
                </button>
                <div className="flex flex-wrap content-start gap-1.5">
                  {r.steps.map((s) => (
                    <StepChip key={s.id} step={s} onOpen={(x) => setStep({ step: x, ticket: r.ticket_number })} onDragStart={(x) => setDragged({ step: x, ticket: r.ticket_number })} onDragEnd={() => setDragged(null)} />
                  ))}
                </div>
                <div className="text-[12px] text-muted-foreground lg:text-right">
                  {r.status === "active" ? (
                    <>
                      <p>Here {waitLabel(r.arrived_at)}</p>
                      <p>{r.est_high ? `${rangeText(r.est_low, r.est_high)} left` : "No estimate yet"}</p>
                      {r.stepped_out && <StatusPill tone="info">Stepped out</StatusPill>}
                    </>
                  ) : (
                    <StatusPill tone={r.status === "completed" ? "success" : "danger"}>{r.status === "completed" ? "Completed" : "Left"}</StatusPill>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {step && <StepDialog step={step.step} ticket={step.ticket} initialRoom={step.roomId} onClose={() => setStep(null)} />}
      {selected && <JourneyDialog row={selected} onClose={() => setRowId("")} />}
    </div>
  );
}

export default BoardPage;
