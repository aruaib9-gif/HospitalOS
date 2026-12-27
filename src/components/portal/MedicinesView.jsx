import MedicineItem from "@/components/portal/MedicineItem";
import PortalError from "@/components/portal/PortalError";
import PrivateLock from "@/components/portal/PrivateLock";
import RecordList from "@/components/portal/RecordList";
import { useMedicines } from "@/lib/portal/usePortal";

export default function MedicinesView({ person }) {
  const { data, error } = useMedicines(person.id);
  if (error) return <PortalError error={error} />;
  if (!data) return <div className="h-48 animate-pulse rounded-xl bg-muted" />;
  const of = (state) => data.medicines.filter((m) => m.state === state);
  const list = (title, state, empty) => <RecordList title={title} empty={empty} items={of(state)} render={(m) => <MedicineItem medicine={m} person={person} />} />;
  return (
    <>
      {data.notes.map((note) => (
        <p key={note} className="rounded-xl bg-muted px-4 py-3 text-[15px]">
          {note}
        </p>
      ))}
      {list("Taking now", "current", "No current medicines from this hospital.")}
      {of("stopped").length > 0 && list("Stopped", "stopped")}
      {of("finished").length > 0 && list("Finished", "finished")}
      <PrivateLock lock={data.locked} />
      <p className="text-[15px] text-muted-foreground">
        This list shows only medicines from this hospital. Do not stop or change a medicine without asking.{" "}
        {data.phone && (
          <a className="font-medium text-primary underline" href={`tel:${data.phone}`}>
            Call {data.phone}
          </a>
        )}
      </p>
    </>
  );
}
