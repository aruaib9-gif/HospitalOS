import { useState } from "react";
import PortalError from "@/components/portal/PortalError";
import RecordList from "@/components/portal/RecordList";
import ComplaintForm from "@/components/portal/service/ComplaintForm";
import Steps from "@/components/portal/service/Steps";
import Button from "@/components/ui-kit/Button";
import { longDay } from "@/lib/portal/dates";
import { COMPLAINT_STATUS } from "@/lib/portal/serviceCore";
import { useMyComplaints } from "@/lib/portal/useService";

export default function ComplaintsView({ person }) {
  const { data, error } = useMyComplaints(person.id);
  const [writing, setWriting] = useState(false);
  const [sent, setSent] = useState("");
  if (error && !data) return <PortalError error={error} />;
  if (!data) return <div className="h-64 animate-pulse rounded-xl bg-muted" />;
  return (
    <>
      {sent && (
        <div role="status" className="rounded-xl bg-accent px-4 py-4">
          <p>We have your complaint. Your reference is</p>
          <p className="text-[24px] font-semibold">{sent}</p>
        </div>
      )}
      {writing ? (
        <ComplaintForm
          person={person}
          promise={data.promise}
          onSent={(reference) => {
            setSent(reference);
            setWriting(false);
          }}
        />
      ) : (
        <Button className="h-12 px-6 text-[16px]" onClick={() => setWriting(true)}>
          Make a complaint
        </Button>
      )}
      {(data.items.length > 0 || !writing) && (
        <RecordList
          title="Your complaints"
          empty="You have not sent any."
          items={data.items}
          render={(c) => (
            <details>
              <summary className="cursor-pointer py-1">
                <span className="text-[17px] font-medium">{c.reference}</span>
                <span className="block text-[15px]">{c.about}</span>
                <span className="block text-[15px] text-muted-foreground">
                  {COMPLAINT_STATUS[c.status]}
                  {c.due_at && `. We will answer by ${longDay(c.due_at.slice(0, 10))}`}
                </span>
              </summary>
              <p className="mt-2 whitespace-pre-wrap break-words">{c.text}</p>
              {c.file && <p className="mt-1 text-[15px] text-muted-foreground">Attached: {c.file}</p>}
              {c.response && (
                <div className="mt-3 rounded-lg bg-muted px-4 py-3">
                  <p className="font-medium">Our answer</p>
                  <p className="whitespace-pre-wrap">{c.response}</p>
                </div>
              )}
              <Steps history={c.history} />
            </details>
          )}
        />
      )}
    </>
  );
}
