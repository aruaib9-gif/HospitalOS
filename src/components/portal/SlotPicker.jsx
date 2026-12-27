import { useState } from "react";
import { lagosDate, lagosTime, whenText } from "@/lib/hospital/bookingCore";
import { cn } from "@/lib/utils";

const noon = (date) => `${date}T11:00:00Z`;

// Days first, then the free times of that day. A full day stays visible so the
// patient can see why it is not offered, and is pointed to the next free time.
export default function SlotPicker({ days, next, slot, onPick, waitlist }) {
  const [chosen, setChosen] = useState("");
  const day = days.find((d) => d.date === chosen) || days.find((d) => d.slots.length) || days[0];
  if (!day) return <p className="rounded-xl bg-muted px-4 py-3">No online times in this period. Please call the hospital.</p>;

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Day" className="flex gap-2 overflow-x-auto pb-2">
        {days.map((d) => (
          <button
            key={d.date}
            type="button"
            aria-pressed={d.date === day.date}
            onClick={() => setChosen(d.date)}
            className={cn("min-h-14 shrink-0 rounded-lg border px-3 text-[15px] font-medium", d.date === day.date ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card", !d.slots.length && d.date !== day.date && "text-muted-foreground")}
          >
            {lagosDate(noon(d.date))}
            <span className="block text-[13px] font-normal">{d.slots.length ? `${d.slots.length} free` : "Full"}</span>
          </button>
        ))}
      </div>
      {day.slots.length > 0 ? (
        <div role="group" aria-label="Time" className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {day.slots.map((s) => {
            const picked = slot?.at === s.at && slot.clinician_id === s.clinician_id;
            return (
              <button key={`${s.at}${s.clinician_id}`} type="button" aria-pressed={picked} onClick={() => onPick(s)} className={cn("min-h-12 rounded-lg border px-2 py-2 text-[16px] font-medium", picked ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card")}>
                {lagosTime(s.at)}
                <span className="block truncate text-[13px] font-normal">{s.clinician_name}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="rounded-xl bg-muted px-4 py-3">
          {lagosDate(noon(day.date))} is full. {next ? `The next free time is ${whenText(next.at)}.` : "There is no free time in this period."}
        </p>
      )}
      {waitlist}
    </div>
  );
}
