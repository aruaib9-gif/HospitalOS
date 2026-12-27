"use client";

import { useState } from "react";
import Link from "next/link";
import PortalError from "@/components/portal/PortalError";
import RecordList from "@/components/portal/RecordList";
import Button from "@/components/ui-kit/Button";
import { formatDateTime } from "@/lib/hospital/format";
import { closeMyAccount, endPortalSession } from "@/lib/portal/portalPatient";
import { signInAgain, usePortalAction, usePortalSecurity } from "@/lib/portal/usePortal";

const EVENTS = {
  sign_in: "Signed in",
  session_ended: "Signed out of a device",
  code_failed: "A code did not work",
  activated: "Record linked",
  account_moved: "Record moved to a new sign-in",
  proxy_added: "Started helping someone",
  proxy_ended: "Stopped helping someone",
  preregistered: "Sent details to a hospital",
  account_closed: "Portal account closed",
};

function deviceName(agent = "") {
  const system = /Android/.test(agent) ? "Android phone" : /iPhone|iPad/.test(agent) ? "iPhone or iPad" : /Windows/.test(agent) ? "Windows computer" : /Mac/.test(agent) ? "Mac" : "Another device";
  const browser = /Edg\//.test(agent) ? "Edge" : /OPR|Opera/.test(agent) ? "Opera" : /Chrome/.test(agent) ? "Chrome" : /Firefox/.test(agent) ? "Firefox" : /Safari/.test(agent) ? "Safari" : "";
  return [system, browser].filter(Boolean).join(", ");
}

function SecurityPage() {
  const { data, error } = usePortalSecurity();
  const end = usePortalAction(endPortalSession);
  const close = usePortalAction(closeMyAccount, () => signInAgain("/portal/activate"));
  const [closing, setClosing] = useState(false);
  if (error) return <PortalError error={error} />;
  if (!data) return <div className="h-48 animate-pulse rounded-xl bg-muted" />;

  return (
    <>
      <div>
        <h1 className="text-[22px] font-semibold">Security</h1>
        <p className="break-all text-muted-foreground">{data.email}</p>
        <div className="flex flex-wrap gap-x-5">
          <Link href="/forgot-password" className="inline-flex h-11 items-center font-medium text-primary underline">
            Change password
          </Link>
          <Link href="/mfa" className="inline-flex h-11 items-center font-medium text-primary underline">
            Second sign-in step
          </Link>
        </div>
      </div>
      <PortalError error={end.error} />
      <RecordList
        title="Signed in now"
        empty=""
        items={data.sessions}
        render={(s) => (
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="font-medium">{deviceName(s.device)}</p>
              <p className="text-[14px] text-muted-foreground">{s.current ? "This device" : `Last used ${formatDateTime(s.last_seen_at)}`}</p>
            </div>
            {!s.current && (
              <Button variant="outline" className="h-11 px-4 text-[15px]" disabled={end.isPending} onClick={() => end.mutate({ sessionId: s.id })}>
                Sign out
              </Button>
            )}
          </div>
        )}
      />
      <RecordList
        title="Recent activity"
        empty="Nothing yet."
        items={data.events}
        render={(e) => (
          <>
            <p className="font-medium">{EVENTS[e.kind]}</p>
            <p className="text-[14px] text-muted-foreground">
              {formatDateTime(e.at)}, {deviceName(e.device)}
            </p>
          </>
        )}
      />
      <p className="text-[15px]">See something you did not do? Change your password, then call the hospital.</p>
      {data.hasAccount && (
        <section className="space-y-3 border-t border-border pt-5">
          <h2 className="text-[18px] font-semibold">Close my portal account</h2>
          <p className="text-[15px] text-muted-foreground">Your hospital record is kept. People you added lose access. You can come back with a new code from reception.</p>
          <PortalError error={close.error} />
          {closing ? (
            <div className="flex gap-2">
              <Button variant="danger" className="h-12 px-4 text-[16px]" disabled={close.isPending} onClick={() => close.mutate()}>
                Yes, close it
              </Button>
              <Button variant="outline" className="h-12 px-4 text-[16px]" onClick={() => setClosing(false)}>
                Keep it
              </Button>
            </div>
          ) : (
            <Button variant="outline" className="h-12 px-4 text-[16px]" onClick={() => setClosing(true)}>
              Close account
            </Button>
          )}
        </section>
      )}
    </>
  );
}

export default SecurityPage;
