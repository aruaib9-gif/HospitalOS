import Link from "next/link";
import PersonPage from "@/components/portal/PersonPage";
import PortalError from "@/components/portal/PortalError";
import { useBills } from "@/lib/portal/usePortal";
import { withSearch } from "@/lib/href";

function Loaded({ person, children }) {
  const { data, error } = useBills(person.id);
  if (error && !data) return <PortalError error={error} />;
  if (!data) return <div className="h-64 animate-pulse rounded-xl bg-muted" />;
  return children(person, data);
}

// Every bills page: checks the access, loads the account once, and offers the
// way back.
export default function BillsPage({ title, back = true, children }) {
  return (
    <PersonPage title={title}>
      {(person) =>
        person.scope === "appointments" ? (
          <p className="rounded-xl bg-muted px-4 py-3">Your access to this record does not include bills. The patient or the hospital can change this.</p>
        ) : (
          <>
            {back && (
              <Link href={withSearch("/portal/bills", { person: person.id })} className="inline-flex h-11 items-center text-[16px] font-medium text-primary underline">
                Back to bills
              </Link>
            )}
            <Loaded person={person}>{children}</Loaded>
          </>
        )
      }
    </PersonPage>
  );
}
