import MedicineReminder from "@/components/portal/MedicineReminder";
import RepeatBox from "@/components/portal/RepeatBox";
import { formatDateTime } from "@/lib/hospital/format";
import { longDay } from "@/lib/portal/dates";

export default function MedicineItem({ medicine, person }) {
  if (medicine.locked) return <p className="text-[16px] font-medium">Private medicine</p>;
  const current = medicine.state === "current";
  return (
    <div className="space-y-2 py-1">
      <div>
        <p className="text-[17px] font-medium">
          {medicine.name}
          {medicine.brand && <span className="font-normal text-muted-foreground"> ({medicine.brand})</span>}
        </p>
        <p className="text-[16px]">{medicine.how}</p>
        <p className="text-[14px] text-muted-foreground">
          {medicine.prescriber}, {formatDateTime(medicine.at)}
        </p>
        {medicine.state === "stopped" && <p className="text-[15px] font-medium">Stopped {formatDateTime(medicine.stopped_at)}. Do not take it.</p>}
        {medicine.replaced && <p className="text-[15px]">Replaced by your repeat.</p>}
        {medicine.state === "finished" && !medicine.replaced && medicine.until && <p className="text-[15px]">Finished {longDay(medicine.until)}</p>}
        {medicine.waiting && <p className="text-[15px]">Not collected yet.</p>}
        {medicine.owed > 0 && <p className="text-[15px] font-medium">The pharmacy still owes you {medicine.owed}.</p>}
      </div>
      {medicine.given.length > 0 && (
        <details className="text-[15px]">
          <summary className="flex min-h-11 cursor-pointer items-center text-primary underline">When you collected it</summary>
          <ul>
            {medicine.given.map((g) => (
              <li key={g.id}>
                {formatDateTime(g.at)}: {g.quantity}
                {g.brand && `, ${g.brand}`}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        {current && medicine.doses > 0 && medicine.until && <MedicineReminder medicine={medicine} />}
        {(medicine.can_repeat || medicine.repeat) && <RepeatBox medicine={medicine} person={person} />}
      </div>
    </div>
  );
}
