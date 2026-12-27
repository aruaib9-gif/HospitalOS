import Link from "next/link";
import MessageChoices from "@/components/portal/MessageChoices";
import PortalError from "@/components/portal/PortalError";
import SharingConsent from "@/components/portal/SharingConsent";
import Tick from "@/components/portal/Tick";
import Button from "@/components/ui-kit/Button";
import { formatDateTime } from "@/lib/hospital/format";
import { CONSENT_TEXTS } from "@/lib/portal/consentText";
import { saveConsent } from "@/lib/portal/portalProfile";
import { usePortalAction, usePrivacy } from "@/lib/portal/usePortal";
import { withSearch } from "@/lib/href";

function Notice({ kind, done, canEdit, save }) {
  const { title, paragraphs, button } = CONSENT_TEXTS[kind];
  return (
    <details open={!done} className="rounded-xl border border-border bg-card px-4 py-3">
      <summary className="min-h-8 cursor-pointer text-[17px] font-medium">
        {title}
        {done && <span className="font-normal text-muted-foreground">, {kind === "portal_terms" ? "agreed" : "read"}</span>}
      </summary>
      <div className="mt-2 space-y-3 text-[16px]">
        {paragraphs.map((text) => (
          <p key={text}>{text}</p>
        ))}
        {!done && canEdit && (
          <Button className="h-12 px-5 text-[16px]" disabled={save.isPending} onClick={() => save.mutate({ kind })}>
            {button}
          </Button>
        )}
      </div>
    </details>
  );
}

export default function PrivacyView({ person }) {
  const full = person.scope === "full";
  const { data, error } = usePrivacy(person.id, { enabled: full });
  const action = usePortalAction(saveConsent);
  const save = { ...action, mutate: (fields) => action.mutate({ patientId: person.id, ...fields }) };
  if (!full) return <p>Your access does not include {person.name}&apos;s privacy choices.</p>;
  if (error && !data) return <PortalError error={error} />;
  if (!data) return <div className="h-64 animate-pulse rounded-xl bg-muted" />;

  return (
    <>
      <section className="space-y-3">
        <Notice kind="privacy_notice" done={data.notice} canEdit={data.can_edit} save={save} />
        <Notice kind="portal_terms" done={data.terms} canEdit={data.can_edit} save={save} />
        <PortalError error={action.error} />
      </section>
      <MessageChoices person={person} privacy={data} />
      <section>
        <h2 className="text-[18px] font-semibold">Research</h2>
        <div className="mt-2 rounded-xl border border-border bg-card">
          <Tick label={CONSENT_TEXTS.research.paragraphs[0]} checked={data.research} disabled={!data.can_edit || action.isPending} onChange={(e) => save.mutate({ kind: "research", on: e.target.checked })} />
        </div>
      </section>
      <SharingConsent person={person} privacy={data} />
      {data.can_edit && (
        <section>
          <h2 className="text-[18px] font-semibold">My data</h2>
          <Link href={withSearch("/portal/requests", { person: person.id })} className="inline-flex min-h-11 items-center font-medium text-primary underline">
            Ask for a copy, a correction or something else
          </Link>
        </section>
      )}
      {data.history.length > 0 && (
        <details>
          <summary className="min-h-11 cursor-pointer text-[16px] font-medium text-primary underline">History of my choices</summary>
          <ul className="mt-2 divide-y divide-border rounded-xl border border-border bg-card">
            {data.history.map((h) => (
              <li key={h.id} className="px-4 py-3">
                {CONSENT_TEXTS[h.kind].title}: {h.decision}
                {h.recipient && `, ${h.recipient}`}
                <span className="block text-[14px] text-muted-foreground">
                  {formatDateTime(h.at)}, by {h.by}, version {h.version}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
