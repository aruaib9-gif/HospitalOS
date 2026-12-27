import PortalError from "@/components/portal/PortalError";
import Tick from "@/components/portal/Tick";
import { savePreferences } from "@/lib/portal/portalProfile";
import { usePortalAction } from "@/lib/portal/usePortal";

const CHANNELS = [
  ["whatsapp", "WhatsApp"],
  ["sms", "SMS"],
  ["email", "Email"],
];

// Each tick saves at once.
export default function MessageChoices({ person, privacy }) {
  const save = usePortalAction(savePreferences);
  const shown = save.isPending ? save.variables.preference : privacy.preference;
  const tick = (key) => ({
    checked: shown[key],
    disabled: !privacy.can_edit || save.isPending,
    onChange: (event) => save.mutate({ patientId: person.id, preference: { ...privacy.preference, [key]: event.target.checked } }),
  });

  return (
    <section>
      <h2 className="text-[18px] font-semibold">How we contact you</h2>
      <div className="mt-2 divide-y divide-border rounded-xl border border-border bg-card">
        {CHANNELS.map(([key, label]) => (
          <Tick key={key} label={label} hint={privacy.connected.includes(key) ? "" : "Not in use at this hospital yet"} {...tick(key)} />
        ))}
        <Tick label="Remind me about appointments" {...tick("reminders")} />
        <Tick label="Send me health tips and offers" {...tick("marketing")} />
      </div>
      <p className="mt-2 text-[15px] text-muted-foreground">Turn off all three to see messages only here. We never put health details in a text or an email.</p>
      <PortalError error={save.error} />
    </section>
  );
}
