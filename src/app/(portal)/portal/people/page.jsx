"use client";

import Link from "next/link";
import AccessRow from "@/components/portal/AccessRow";
import ConfirmIdentity from "@/components/portal/ConfirmIdentity";
import PortalError from "@/components/portal/PortalError";
import ShareForm from "@/components/portal/ShareForm";
import { PROXY_TYPES, SCOPES } from "@/lib/portal/portalCore";
import { stopProxy } from "@/lib/portal/portalPatient";
import { useMyProxies, usePortalAction, usePortalHome } from "@/lib/portal/usePortal";

const list = "mt-3 divide-y divide-border rounded-xl border border-border bg-card";
const until = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

function PeoplePage() {
  const home = usePortalHome();
  const mine = useMyProxies();
  const stop = usePortalAction(stopProxy);
  const error = home.error || mine.error;
  if (error) return <PortalError error={error} />;
  if (!home.data || !mine.data) return <div className="h-48 animate-pulse rounded-xl bg-muted" />;
  const managed = home.data.people.filter((p) => p.relation !== "self");
  const { proxies, canShare, fresh } = mine.data;

  return (
    <>
      <PortalError error={stop.error} />
      <section>
        <h1 className="text-[22px] font-semibold">People I help</h1>
        {managed.length === 0 && <p className="mt-2 text-muted-foreground">Nobody yet. To help a child or a relative, ask at reception or ask them for a code.</p>}
        {managed.length > 0 && (
          <ul className={list}>
            {managed.map((p) => (
              <AccessRow
                key={p.proxy_id}
                name={p.name}
                detail={`${SCOPES[p.scope]}, until ${until(p.valid_to)}`}
                action="Stop helping"
                question={`You will no longer see ${p.name}'s record.`}
                busy={stop.isPending}
                onConfirm={() => stop.mutate({ proxyId: p.proxy_id })}
              />
            ))}
          </ul>
        )}
        <Link href="/portal/activate" className="mt-2 inline-flex h-11 items-center text-[16px] font-medium text-primary underline">
          I have a code
        </Link>
      </section>

      <section>
        <h2 className="text-[22px] font-semibold">People who can see my record</h2>
        {proxies.length === 0 && <p className="mt-2 text-muted-foreground">Only you and your care team.</p>}
        {proxies.length > 0 && (
          <ul className={list}>
            {proxies.map((p) => {
              const legal = p.type === "legal_authority";
              return (
                <AccessRow
                  key={p.id}
                  name={p.name}
                  detail={`${PROXY_TYPES[p.type]}. ${SCOPES[p.scope]}, until ${until(p.valid_to)}. ${p.status === "pending" ? "Code not used yet. " : ""}${legal ? "Only the hospital can change this." : ""}`}
                  action={!legal && fresh ? "Stop access" : null}
                  question={`${p.name} will lose access within a minute.`}
                  busy={stop.isPending}
                  onConfirm={() => stop.mutate({ proxyId: p.id })}
                />
              );
            })}
          </ul>
        )}
      </section>

      {!fresh && (canShare.length > 0 || proxies.length > 0) && <ConfirmIdentity>You need this to add or stop someone.</ConfirmIdentity>}
      {fresh && canShare.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-[22px] font-semibold">Let someone help me</h2>
          <ShareForm records={canShare} />
        </section>
      )}
    </>
  );
}

export default PeoplePage;
