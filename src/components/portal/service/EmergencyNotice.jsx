import { Phone } from "lucide-react";

// Shown the moment the words suggest an emergency. It never blocks the call.
export default function EmergencyNotice({ phone, read, onRead }) {
  return (
    <div role="alert" className="space-y-3 rounded-xl bg-destructive p-4 text-destructive-foreground">
      <p className="text-[20px] font-semibold leading-snug">This may be an emergency</p>
      <p>Do not wait for a reply here. Call now, or come to the hospital.</p>
      <a href={`tel:${phone.replace(/[^+0-9]/g, "")}`} className="flex min-h-14 items-center justify-center gap-2 rounded-lg bg-card px-4 text-[20px] font-semibold text-destructive">
        <Phone className="h-5 w-5" aria-hidden="true" />
        Call {phone}
      </a>
      <label className="flex min-h-12 items-center gap-3">
        <input type="checkbox" className="h-6 w-6 shrink-0 accent-primary" checked={read} onChange={(event) => onRead(event.target.checked)} />
        <span>I have read this. I still want to send my message.</span>
      </label>
    </div>
  );
}
