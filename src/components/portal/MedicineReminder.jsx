import { useState } from "react";
import { fieldClass } from "@/components/portal/TextField";
import Button from "@/components/ui-kit/Button";
import { downloadReminders } from "@/lib/portal/calendar";

const TIMES = { 1: ["08:00"], 2: ["08:00", "20:00"], 3: ["08:00", "14:00", "20:00"], 4: ["06:00", "12:00", "18:00", "22:00"] };

export default function MedicineReminder({ medicine }) {
  const [open, setOpen] = useState(false);
  const [times, setTimes] = useState(TIMES[medicine.doses] || TIMES[4]);
  if (!open) {
    return (
      <Button variant="outline" className="h-12 px-4 text-[16px]" onClick={() => setOpen(true)}>
        Set reminders
      </Button>
    );
  }
  const left = Math.max(1, Math.min(medicine.days || 30, Math.ceil((Date.parse(`${medicine.until}T23:59:59+01:00`) - Date.now()) / 86_400_000)));
  return (
    <form
      className="w-full space-y-3 rounded-lg bg-muted p-3"
      onSubmit={(event) => {
        event.preventDefault();
        downloadReminders({ id: medicine.id, times: [...new Set(times)], days: left });
        setOpen(false);
      }}
    >
      <p className="text-[15px]">Choose your times. We make a file for your phone&apos;s calendar. The alarm says &quot;Health reminder&quot;, not the medicine.</p>
      <div className="grid grid-cols-2 gap-3">
        {times.map((time, index) => (
          <label key={index} className="text-[15px]">
            Time {index + 1}
            <input type="time" required className={fieldClass} value={time} onChange={(event) => setTimes((prev) => prev.map((t, i) => (i === index ? event.target.value : t)))} />
          </label>
        ))}
      </div>
      <div className="flex gap-2">
        <Button type="submit" className="h-12 px-4 text-[16px]">
          Add to my calendar
        </Button>
        <Button variant="ghost" className="h-12 px-4 text-[16px]" onClick={() => setOpen(false)}>
          Close
        </Button>
      </div>
    </form>
  );
}
