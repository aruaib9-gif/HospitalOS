"use client";

import { useState } from "react";
import { ScrollText } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import { useAudit } from "@/lib/hospital/queries";
import { formatDateTime } from "@/lib/hospital/format";
import SelectField from "@/components/ui/select-field";


const ACTION_TONE = {
  read: "neutral",
  create: "info",
  update: "warning",
  sign: "success",
  amend: "warning",
  verify: "success",
  dispense: "success",
  assign_role: "danger",
  break_glass: "danger",
  break_glass_alert: "danger",
  access_denied: "danger",
  sign_in: "success",
  sign_in_failed: "warning",
  sign_in_locked: "danger",
  session_revoked: "danger",
  invite: "info",
  approve: "success",
  suspend: "danger",
  reactivate: "success",
  close: "neutral",
  settings_update: "warning",
  login_provision: "neutral",
};

const ACTIONS = [
  "read",
  "create",
  "update",
  "sign",
  "amend",
  "verify",
  "dispense",
  "assign_role",
  "break_glass",
  "break_glass_alert",
  "access_denied",
  "sign_in",
  "sign_in_failed",
  "sign_in_locked",
  "session_revoked",
  "invite",
  "approve",
  "suspend",
  "reactivate",
  "close",
  "settings_update",
];

const EMPTY = { actor: "", patientMrn: "", action: "", outcome: "", from: "", to: "" };

function AuditTrail() {
  const [draft, setDraft] = useState(EMPTY);
  const [applied, setApplied] = useState({});
  const { data, isLoading, error } = useAudit(applied);
  const items = data?.items || [];

  const set = (key) => (event) => setDraft((prev) => ({ ...prev, [key]: event.target.value }));

  const apply = (event) => {
    event.preventDefault();
    const payload = {};
    for (const [key, value] of Object.entries(draft)) {
      if (value) payload[key] = value;
    }
    setApplied(payload);
  };

  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-6 px-5 py-7">
      <PageHeader
        eyebrow="Privacy & compliance"
        title="Audit trail"
        description="Every read, write, signature, role change, refused attempt and sign-in for this facility. Append-only: there is no edit or delete path anywhere in the app."
        actions={
          <Button variant="outline" onClick={() => { setDraft(EMPTY); setApplied({}); }}>
            Clear filters
          </Button>
        }
      />

      <Panel title="Filters">
        <form onSubmit={apply} className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6">
          <Field label="User" className="lg:col-span-2">
            <input className={inputClass} value={draft.actor} onChange={set("actor")} placeholder="Name or user id" />
          </Field>
          <Field label="Patient MRN">
            <input className={inputClass} value={draft.patientMrn} onChange={set("patientMrn")} placeholder="GCH/2026/…" />
          </Field>
          <Field label="Action">
            <SelectField className={inputClass} value={draft.action} onChange={set("action")}>
              <option value="">Any</option>
              {ACTIONS.map((action) => (
                <option key={action} value={action}>
                  {action.replace(/_/g, " ")}
                </option>
              ))}
            </SelectField>
          </Field>
          <Field label="Outcome">
            <SelectField className={inputClass} value={draft.outcome} onChange={set("outcome")}>
              <option value="">Any</option>
              <option value="success">Success</option>
              <option value="denied">Denied</option>
            </SelectField>
          </Field>
          <Field label="From">
            <input type="date" className={inputClass} value={draft.from} onChange={set("from")} />
          </Field>
          <Field label="To">
            <input type="date" className={inputClass} value={draft.to} onChange={set("to")} />
          </Field>
          <div className="flex items-end lg:col-span-2">
            <Button type="submit">Apply filters</Button>
          </div>
        </form>
      </Panel>

      <Panel title="Events" meta={items.length ? `${items.length} shown` : undefined}>
        {isLoading ? (
          <p className="px-5 py-8 text-center text-[12.5px] text-muted-foreground">Loading audit events…</p>
        ) : error ? (
          <div className="p-4">
            <ErrorNote error={error} />
          </div>
        ) : items.length ? (
          <ul>
            {items.map((event) => (
              <li key={event.id} className="flex flex-wrap items-start gap-3 border-b border-border px-5 py-2.5 last:border-b-0">
                <span className="w-[112px] shrink-0 font-mono text-[10.5px] text-muted-foreground">
                  {formatDateTime(event.created_date)}
                </span>
                <StatusPill tone={event.outcome === "denied" ? "danger" : ACTION_TONE[event.action] || "neutral"}>
                  {String(event.action).replace(/_/g, " ")}
                </StatusPill>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] text-foreground">
                    {event.actor_name || "Unknown"}
                    {event.actor_role ? ` · ${event.actor_role}` : ""}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {event.resource_type}
                    {event.patient_mrn ? ` · ${event.patient_mrn}` : ""}
                    {event.detail ? ` · ${event.detail}` : ""}
                  </span>
                </span>
                {event.break_glass && <StatusPill tone="danger">break-glass</StatusPill>}
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground/70">
                  {event.ip_address}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty icon={ScrollText} title="No events" hint="Nothing matches these filters." />
        )}
      </Panel>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Audit trail · HospitalOS</title>
      <AuditTrail />
    </>
  );
}
