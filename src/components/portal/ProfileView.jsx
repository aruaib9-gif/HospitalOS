import Link from "next/link";
import DetailsForm from "@/components/portal/DetailsForm";
import HealthInfo from "@/components/portal/HealthInfo";
import PhoneCard from "@/components/portal/PhoneCard";
import PortalError from "@/components/portal/PortalError";
import { useProfile } from "@/lib/portal/usePortal";
import { withSearch } from "@/lib/href";

const PAYER = { self_pay: "Paying for myself", hmo: "HMO", nhia: "NHIA", corporate: "Company cover" };
const link = "inline-flex h-11 items-center font-medium text-primary underline";
const birthday = (date) => (date ? new Date(`${date.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }) : "Not recorded");

export default function ProfileView({ person }) {
  const full = person.scope === "full";
  const { data, error } = useProfile(full ? person.id : "");
  const search = { person: person.id };
  const links = (
    <nav aria-label="Settings" className="flex flex-wrap gap-x-5">
      {full && (
        <Link href={withSearch("/portal/privacy", search)} className={link}>
          Privacy and consent
        </Link>
      )}
      <Link href="/portal/security" className={link}>
        Security
      </Link>
    </nav>
  );
  if (!full) {
    return (
      <>
        {links}
        <p>Your access does not include {person.name}&apos;s profile.</p>
      </>
    );
  }
  if (error && !data) return <PortalError error={error} />;
  if (!data) return <div className="h-64 animate-pulse rounded-xl bg-muted" />;

  const { fixed } = data;
  const rows = [
    ["Name", fixed.name],
    ["Hospital number (MRN)", fixed.mrn],
    ["Date of birth", birthday(fixed.birth_date)],
    ["Sex", fixed.sex ? fixed.sex[0].toUpperCase() + fixed.sex.slice(1) : "Not recorded"],
    ["Who pays", [PAYER[fixed.payer_type], fixed.hmo_name, fixed.hmo_member_number].filter(Boolean).join(", ")],
  ];
  return (
    <>
      {links}
      <section>
        <dl className="divide-y divide-border rounded-xl border border-border bg-card">
          {rows.map(([label, value]) => (
            <div key={label} className="flex flex-wrap justify-between gap-x-4 px-4 py-3">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-[15px] text-muted-foreground">To change these, bring your papers to reception.</p>
      </section>
      <HealthInfo person={person} profile={data} />
      <PhoneCard person={person} profile={data} />
      <DetailsForm person={person} details={data.details} canEdit={data.can_edit} />
    </>
  );
}
