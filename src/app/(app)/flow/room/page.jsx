"use client";

import { BellRing } from "lucide-react";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PageHeader from "@/components/ui-kit/PageHeader";
import CurrentPatient from "@/components/flow/CurrentPatient";
import LiveBadge from "@/components/flow/LiveBadge";
import NextUp from "@/components/flow/NextUp";
import RoomPicker from "@/components/flow/RoomPicker";
import { callNextPatient, closeRoom, setRoomPaused } from "@/lib/hospital/flowRoom";
import { useFlowAction, useRoom } from "@/lib/hospital/flowQueries";

function RoomPage() {
  const { data, isLoading, error, live } = useRoom();
  const call = useFlowAction(callNextPatient, { onSuccess: (r) => !r.called && toast.info("Nobody is ready for this room.") });
  const pause = useFlowAction(setRoomPaused);
  const close = useFlowAction(closeRoom);
  const room = data?.room;
  const paused = room?.status === "paused";

  return (
    <div className="mx-auto w-full max-w-[900px] space-y-5 px-4 py-6 sm:px-6 lg:py-9">
      <PageHeader
        title={room ? room.name : "My room"}
        description={room ? [room.floor, room.services.join(", ")].filter(Boolean).join(" · ") : "Open the room or desk you are working from to start calling patients."}
        actions={
          room && (
            <>
              <LiveBadge live={live} />
              <Button variant="outline" disabled={pause.isPending || !!data.current} onClick={() => pause.mutate({ paused: !paused })}>
                {paused ? "Resume" : "Take a break"}
              </Button>
              <Button variant="ghost" disabled={close.isPending || !!data.current} onClick={() => close.mutate()}>
                Close room
              </Button>
            </>
          )
        }
      />
      <ErrorNote error={(!data && error) || call.error || pause.error || close.error} />
      {isLoading && <div className="h-48 animate-pulse rounded-xl bg-muted" />}
      {data && !room && <RoomPicker choices={data.choices} />}
      {room && (
        <>
          {data.current ? (
            <CurrentPatient key={data.current.step_id} current={data.current} settings={data.settings} transferTo={data.transfer_to} />
          ) : (
            <Button className="h-24 w-full rounded-xl text-[22px] font-semibold" disabled={paused || call.isPending} onClick={() => call.mutate()}>
              <BellRing className="mr-1 h-6 w-6" />
              {paused ? "On a break" : call.isPending ? "Calling…" : "Call next"}
            </Button>
          )}
          {room.auto_call && !paused && <p className="text-[12.5px] text-muted-foreground">This room calls the next patient automatically when it is free.</p>}
          <NextUp rows={data.next} waiting={data.waiting} canPick={!data.current && !paused} />
        </>
      )}
    </div>
  );
}

export default RoomPage;
