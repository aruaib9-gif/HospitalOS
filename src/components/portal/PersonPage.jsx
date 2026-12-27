import { useSearchParams } from "next/navigation";
import PersonSwitch from "@/components/portal/PersonSwitch";
import PortalError from "@/components/portal/PortalError";
import Welcome from "@/components/portal/Welcome";
import { usePortalHome } from "@/lib/portal/usePortal";

// Every page about one person: says whose record it is, then shows it.
export default function PersonPage({ title, children }) {
  const wanted = useSearchParams().get("person");
  const { data, error } = usePortalHome();
  if (error && !data) return <PortalError error={error} />;
  if (!data) return <div className="h-48 animate-pulse rounded-xl bg-muted" />;
  if (!data.people.length) return <Welcome />;
  const person = data.people.find((p) => p.id === wanted) || data.people[0];

  return (
    <>
      <PersonSwitch people={data.people} current={person} />
      <div>
        <h1 className="text-[26px] font-semibold leading-tight">{title || person.name}</h1>
        <p className="text-muted-foreground">{title ? `${person.name}, ${person.facility}` : person.facility}</p>
      </div>
      {person.paused && <p className="rounded-xl bg-muted px-4 py-3">This access is paused. Please call or visit the hospital.</p>}
      {person.unverified && (
        <p className="rounded-xl bg-muted px-4 py-3">Your details are with the hospital. Bring your ID to reception on your first visit. They will check it and open your record here.</p>
      )}
      {!person.paused && !person.unverified && (
        <div key={person.id} className="space-y-8">
          {children(person, data)}
        </div>
      )}
    </>
  );
}
