import { useState } from "react";
import { Loader2 } from "lucide-react";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import StatusPill from "@/components/ui-kit/StatusPill";
import { formatDateTime } from "@/lib/hospital/format";
import SelectField from "@/components/ui/select-field";

const METHODS = [
  { id: "in_person", label: "Staff ID card, in person" },
  { id: "video_call", label: "Video call, face and ID" },
  { id: "phone_callback", label: "Callback on the number on file" },
];

// The queue an administrator works: check identity, then approve. An
// administrator-role account always needs a second administrator, and the person
// who verified can never be the person who approves.
export default function RecoveryQueue({ requests = [], onVerify, onApprove, onDecline, busyId }) {
  return (
    <Panel title="Recovery requests" meta={`${requests.length} open`}>
      {requests.length === 0 ? (
        <p className="px-5 py-6 text-[12px] text-muted-foreground">
          No one is waiting for a second-factor reset.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {requests.map((request) => (
            <RecoveryRow
              key={request.id}
              request={request}
              busy={busyId === request.id}
              onVerify={onVerify}
              onApprove={onApprove}
              onDecline={onDecline}
            />
          ))}
        </ul>
      )}
    </Panel>
  );
}

function RecoveryRow({ request, busy, onVerify, onApprove, onDecline }) {
  const [method, setMethod] = useState("in_person");
  const [note, setNote] = useState("");
  const [declineReason, setDeclineReason] = useState("");
  const [declining, setDeclining] = useState(false);

  return (
    <li className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[12.5px] font-medium">{request.staff_name}</p>
        <span className="font-mono text-[10.5px] text-muted-foreground">
          {request.staff_email} · {request.staff_role}
        </span>
        <StatusPill tone={request.status === "awaiting_approval" ? "info" : "warning"}>
          {request.status === "awaiting_approval" ? "identity checked" : "needs identity check"}
        </StatusPill>
        {request.requires_second_approval && <StatusPill tone="purple">needs 2 administrators</StatusPill>}
      </div>

      <p className="text-[11.5px] leading-relaxed text-muted-foreground">
        “{request.reason}” · requested {formatDateTime(request.requested_at)}
        {request.contact_note ? ` · reach them: ${request.contact_note}` : ""}
      </p>
      {request.verified_by_name && (
        <p className="text-[11.5px] text-muted-foreground">
          Identity checked by {request.verified_by_name} ({request.identity_method.replace(/_/g, " ")}):{" "}
          {request.identity_note}
        </p>
      )}

      {request.status === "awaiting_verification" && (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="How you checked identity" htmlFor={`method-${request.id}`}>
            <SelectField
              id={`method-${request.id}`}
              className={inputClass}
              value={method}
              onChange={(event) => setMethod(event.target.value)}
            >
              {METHODS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </SelectField>
          </Field>
          <Field label="Note" htmlFor={`note-${request.id}`} className="min-w-[220px] flex-1">
            <input
              id={`note-${request.id}`}
              className={inputClass}
              maxLength={300}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Staff ID 4417 checked against the register"
            />
          </Field>
          <Button
            size="sm"
            disabled={busy || note.trim().length < 3}
            onClick={() => onVerify(request.id, method, note.trim())}
          >
            {busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
            Record identity check
          </Button>
        </div>
      )}

      {request.status === "awaiting_approval" && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={busy} onClick={() => onApprove(request.id)}>
            {busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
            Approve reset
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDeclining((v) => !v)}>
            Decline
          </Button>
          <span className="text-[11px] text-muted-foreground">
            Ends every session and clears the enrolment. No password or code is ever shown here.
          </span>
        </div>
      )}

      {declining && (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Why" htmlFor={`decline-${request.id}`} className="min-w-[220px] flex-1">
            <input
              id={`decline-${request.id}`}
              className={inputClass}
              maxLength={300}
              value={declineReason}
              onChange={(event) => setDeclineReason(event.target.value)}
              placeholder="Could not confirm identity"
            />
          </Field>
          <Button
            size="sm"
            variant="danger"
            disabled={busy || declineReason.trim().length < 3}
            onClick={() => onDecline(request.id, declineReason.trim())}
          >
            Decline request
          </Button>
        </div>
      )}
    </li>
  );
}