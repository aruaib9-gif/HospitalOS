import Link from "next/link";
import { DoorOpen } from "lucide-react";
import Button from "@/components/ui-kit/Button";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Panel from "@/components/ui-kit/Panel";
import StatusPill from "@/components/ui-kit/StatusPill";
import { openRoom } from "@/lib/hospital/flowRoom";
import { useFlowAction } from "@/lib/hospital/flowQueries";
import { useWorkspace } from "@/lib/hospital/queries";

export default function RoomPicker({ choices }) {
  const open = useFlowAction(openRoom);
  const { data: ws } = useWorkspace();
  // The room on today's roster comes first.
  const sorted = [...choices].sort((a, b) => Number(b.rostered) - Number(a.rostered));

  return (
    <Panel title="Choose your room">
      {open.error && (
        <div className="p-4 pb-0">
          <ErrorNote error={open.error} />
        </div>
      )}
      {!sorted.length ? (
        <div className="pb-6 text-center">
          <Empty icon={DoorOpen} title="No room matches your role yet" hint="An administrator adds rooms and desks, and the services each one delivers." />
          {ws?.permissions?.includes("flow.configure") && (
            <Link href="/flow/setup" className="rounded-lg border border-border px-3.5 py-2 text-[12.5px] font-medium hover:bg-muted">
              Set up rooms
            </Link>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {sorted.map((room) => (
            <li key={room.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-[13.5px] font-medium">
                  {room.name}
                  {room.rostered && <StatusPill tone="primary">On your roster today</StatusPill>}
                </p>
                <p className="text-[12px] text-muted-foreground">{[room.floor, room.services.join(", ")].filter(Boolean).join(" · ")}</p>
              </div>
              {room.taken_by ? (
                <span className="text-[12px] text-muted-foreground">In use by {room.taken_by}</span>
              ) : (
                <Button onClick={() => open.mutate({ pointId: room.id })} disabled={open.isPending}>
                  Open room
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
