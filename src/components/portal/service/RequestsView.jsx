import { useState } from "react";
import ConfirmIdentity from "@/components/portal/ConfirmIdentity";
import PortalError from "@/components/portal/PortalError";
import RecordList from "@/components/portal/RecordList";
import RequestForm from "@/components/portal/service/RequestForm";
import RequestItem from "@/components/portal/service/RequestItem";
import Button from "@/components/ui-kit/Button";
import { canRequest } from "@/lib/portal/serviceCore";
import { useMyRequests } from "@/lib/portal/useService";

export default function RequestsView({ person }) {
  const allowed = canRequest(person);
  const { data, error } = useMyRequests(person.id, { enabled: allowed });
  const [writing, setWriting] = useState(false);
  const [sent, setSent] = useState("");
  if (!allowed) return <p className="rounded-xl bg-muted px-4 py-3">Your access does not cover data requests. {person.name} can ask, or a parent, guardian or legal authority with full access.</p>;
  if (error && !data) return <PortalError error={error} />;
  if (!data) return <div className="h-64 animate-pulse rounded-xl bg-muted" />;
  return (
    <>
      {sent && (
        <div role="status" className="rounded-xl bg-accent px-4 py-4">
          <p>We have your request. Your reference is</p>
          <p className="text-[24px] font-semibold">{sent}</p>
        </div>
      )}
      {!data.fresh && <ConfirmIdentity>Requests and downloads need a recent sign-in.</ConfirmIdentity>}
      {data.fresh && writing && (
        <RequestForm
          person={person}
          info={data}
          onSent={(reference) => {
            setSent(reference);
            setWriting(false);
          }}
        />
      )}
      {data.fresh && !writing && (
        <Button className="h-12 px-6 text-[16px]" onClick={() => setWriting(true)}>
          New request
        </Button>
      )}
      <RecordList title="Your requests" empty="You have not asked for anything yet." items={data.items} render={(r) => <RequestItem person={person} request={r} fresh={data.fresh} />} />
    </>
  );
}
