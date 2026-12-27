import Link from "next/link";
import { canRequest } from "@/lib/portal/serviceCore";
import { useFeedback } from "@/lib/portal/useService";
import { withSearch } from "@/lib/href";

const LINKS = [
  { to: "/portal/messages", label: "Messages", hint: "Write to a clinic or the billing team." },
  { to: "/portal/feedback", label: "Feedback", hint: "Tell us how your visit went." },
  { to: "/portal/complaints", label: "Complaints", hint: "Make a complaint and follow it." },
  { to: "/portal/requests", label: "My data requests", hint: "Copies, corrections and reports.", needs: canRequest },
];

export default function ServiceLinks({ person }) {
  const { data } = useFeedback(person.id, { staleTime: 300_000 });
  const waiting = data?.surveys[0];
  return (
    <section>
      <h2 className="text-[18px] font-semibold">Talk to the hospital</h2>
      <ul className="mt-2 divide-y divide-border rounded-xl border border-border bg-card">
        {LINKS.filter((l) => !l.needs || l.needs(person)).map((l) => (
          <li key={l.to}>
            <Link href={withSearch(l.to, { person: person.id })} className="block px-4 py-3">
              <span className="block text-[17px] font-medium text-primary underline">{l.label}</span>
              <span className="block text-[15px] text-muted-foreground">{l.to === "/portal/feedback" && waiting ? `How was your visit to ${waiting.clinic}?` : l.hint}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
