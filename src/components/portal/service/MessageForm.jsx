import { useState } from "react";
import { useRouter } from "next/navigation";
import PortalError from "@/components/portal/PortalError";
import TextField from "@/components/portal/TextField";
import MessageBox from "@/components/portal/service/MessageBox";
import { CATEGORIES } from "@/lib/portal/serviceCore";
import { useMessageForm } from "@/lib/portal/useService";
import { withSearch } from "@/lib/href";

// refund: the receipt number, when the message asks for money back.
export default function MessageForm({ person, refund = "" }) {
  const { data, error } = useMessageForm(person.id);
  const router = useRouter();
  const [form, setForm] = useState({ teamId: "", category: refund ? "billing" : "", subject: refund ? `Refund for receipt ${refund}` : "", clinicianId: "" });
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  if (error && !data) return <PortalError error={error} />;
  if (!data) return <div className="h-64 animate-pulse rounded-xl bg-muted" />;
  if (!data.open) return <p className="rounded-xl bg-muted px-4 py-3">This hospital does not take messages here yet. Please call or visit.</p>;
  const team = data.teams.find((t) => t.id === form.teamId);

  return (
    <MessageBox
      label={refund ? "How much do you want back, and why?" : "Your message"}
      phone={data.phone}
      urgentWords={data.urgent_words}
      subject={form.subject}
      extra={{ patientId: person.id, ...form }}
      onSent={({ id }) => router.replace(withSearch(`/portal/messages/${id}`, { person: person.id }))}
    >
      {refund && <p className="rounded-xl bg-muted px-4 py-3">Choose the billing team if you see it. The hospital checks every refund before paying it. You can follow it under Receipts and statements.</p>}
      <TextField label="Who is it for?" required value={form.teamId} onChange={(event) => setForm((prev) => ({ ...prev, teamId: event.target.value, clinicianId: "" }))} options={[["", "Choose a team"], ...data.teams.map((t) => [t.id, t.name])]} />
      {team && <p className="text-[15px] text-muted-foreground">{team.reply}</p>}
      {team?.clinicians.length > 0 && <TextField label="Someone in particular (optional)" value={form.clinicianId} onChange={set("clinicianId")} options={[["", "Anyone in the team"], ...team.clinicians.map((c) => [c.id, c.name])]} />}
      <TextField label="What is it about?" required value={form.category} onChange={set("category")} options={[["", "Choose one"], ...data.categories.map((key) => [key, CATEGORIES[key]])]} />
      <TextField label="Subject" required minLength={3} value={form.subject} onChange={set("subject")} />
      {person.relation !== "self" && (
        <p className="rounded-xl bg-muted px-4 py-3 text-[15px]">
          The team will see that this is from you, about {person.name}. {person.name} can read it too, if they use the portal.
        </p>
      )}
    </MessageBox>
  );
}
