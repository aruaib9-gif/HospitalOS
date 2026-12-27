// A calendar file made on the phone. It names the hospital, not the clinic,
// because calendars are often shared.
const stamp = (iso) => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, "");
const safe = (text) => String(text || "").replace(/([\\;,])/g, "\\$1").replace(/\n/g, "\\n");

function saveCalendar(name, lines) {
  const url = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/calendar" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// Daily alarms on the phone itself. They never name the medicine.
export function downloadReminders({ id, times, days }) {
  const local = new Date().toLocaleDateString("en-CA").replace(/-/g, "");
  saveCalendar("medicine-reminders.ics", [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//HospitalOS//Patient portal//EN",
    ...times.flatMap((time) => [
      "BEGIN:VEVENT",
      `UID:${id}-${time.replace(":", "")}@hospitalos`,
      `DTSTAMP:${stamp(new Date())}`,
      `DTSTART:${local}T${time.replace(":", "")}00`,
      "DURATION:PT5M",
      `RRULE:FREQ=DAILY;COUNT=${days}`,
      "SUMMARY:Health reminder",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "DESCRIPTION:Health reminder",
      "TRIGGER:PT0M",
      "END:VALARM",
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
  ]);
}

export function downloadCalendar(appointment, facility) {
  saveCalendar("appointment.ics", [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//HospitalOS//Patient portal//EN",
    "BEGIN:VEVENT",
    `UID:${appointment.id}@hospitalos`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(appointment.at)}`,
    `DTEND:${stamp(Date.parse(appointment.at) + appointment.minutes * 60_000)}`,
    `SUMMARY:${safe(`Appointment, ${facility}`)}`,
    `LOCATION:${safe([facility, appointment.branch, appointment.address].filter(Boolean).join(", "))}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ]);
}
