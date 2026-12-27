import { useState } from "react";
import { DoorOpen, Plus } from "lucide-react";
import Button from "@/components/ui-kit/Button";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Panel from "@/components/ui-kit/Panel";
import PointDialog from "@/components/flow/PointDialog";
import { closeServicePoint } from "@/lib/hospital/flowAdmin";
import { SERVICE_TYPES } from "@/lib/hospital/flowCore";
import { useFlowAction } from "@/lib/hospital/flowQueries";

export default function PointsPanel({ setup }) {
  const [editing, setEditing] = useState(null);
  const close = useFlowAction(closeServicePoint);
  return (
    <Panel
      title="Rooms and desks"
      meta={`${setup.points.length}`}
      action={
        <Button size="sm" onClick={() => setEditing({})}>
          <Plus className="h-3.5 w-3.5" />
          Add
        </Button>
      }
    >
      <ErrorNote error={close.error} />
      {!setup.points.length ? (
        <Empty icon={DoorOpen} title="No rooms yet" hint="Add each consulting room, triage desk, sample bay, pharmacy window and cashier." />
      ) : (
        <ul className="divide-y divide-border">
          {setup.points.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1 basis-60">
                <p className="text-[13.5px] font-medium">{p.name}</p>
                <p className="text-[12px] text-muted-foreground">{[p.floor, p.service_types.map((t) => SERVICE_TYPES[t]?.label).join(", ")].filter(Boolean).join(" · ")}</p>
              </div>
              {p.status !== "closed" && (
                <Button variant="ghost" size="sm" disabled={close.isPending} onClick={() => close.mutate({ id: p.id, retire: false })}>
                  Close for {p.current_staff_name}
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => setEditing(p)}>
                Edit
              </Button>
              <Button variant="ghost" size="sm" disabled={close.isPending} onClick={() => window.confirm(`Remove ${p.name}? Past reports keep it.`) && close.mutate({ id: p.id, retire: true })}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      {editing && <PointDialog point={editing.id ? editing : null} setup={setup} onClose={() => setEditing(null)} />}
    </Panel>
  );
}
