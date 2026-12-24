"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { ShieldCheck } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import StatusPill from "@/components/ui-kit/StatusPill";
import { useOrg } from "@/lib/hospital/queries";
import SubscriptionPanel from "@/components/admin/SubscriptionPanel";
import { attestMfa, saveSettings } from "@/lib/hospital/org";


function SettingsPage() {
  const { data, isLoading, error } = useOrg();
  const save = useAction(saveSettings);
  const attest = useAction(attestMfa);
  const queryClient = useQueryClient();
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data?.settings) setForm({ ...data.settings });
  }, [data]);

  if (isLoading || !form) {
    return (
      <div className="mx-auto w-full max-w-[840px] px-5 py-7">
        <p className="text-[12.5px] text-muted-foreground">Loading settings…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto w-full max-w-[840px] px-5 py-7">
        <ErrorNote error={error} />
      </div>
    );
  }

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await save({
        data: {
          name: form.name,
          address: form.address,
          phone: form.phone,
          mrn_prefix: form.mrn_prefix,
          require_mfa: !!form.require_mfa,
          mfa_grace_days: Number(form.mfa_grace_days) || 0,
          idle_timeout_minutes: Number(form.idle_timeout_minutes) || 15,
          absolute_session_hours: Number(form.absolute_session_hours) || 12,
          lockout_attempts: Number(form.lockout_attempts) || 5,
          lockout_minutes: Number(form.lockout_minutes) || 15,
          lab_pay_before_service: !!form.lab_pay_before_service,
          lab_second_person_validation: !!form.lab_second_person_validation,
          critical_escalation_minutes: Number(form.critical_escalation_minutes) || 30,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["hos", "org"] });
      await queryClient.invalidateQueries({ queryKey: ["hos", "workspace"] });
      toast.success("Facility policy saved.");
    } catch (err) {
      toast.error(err.message || "That did not work.");
    } finally {
      setBusy(false);
    }
  }

  async function attestNow() {
    try {
      await attest();
      await queryClient.invalidateQueries({ queryKey: ["hos", "workspace"] });
      toast.success("MFA enrolment recorded.");
    } catch (err) {
      toast.error(err.message || "That did not work.");
    }
  }

  return (
    <div className="mx-auto w-full max-w-[840px] space-y-6 px-5 py-7">
      <PageHeader
        eyebrow="Facility administration"
        title="Settings"
        description="Identity, record numbering and session policy for this facility."
      />

      <Panel title="Facility">
        <form onSubmit={submit} className="space-y-4 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Facility name">
              <input className={inputClass} value={form.name} onChange={set("name")} required />
            </Field>
            <Field label="Phone">
              <input className={inputClass} value={form.phone} onChange={set("phone")} />
            </Field>
          </div>
          <Field label="Address">
            <input className={inputClass} value={form.address} onChange={set("address")} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="MRN prefix" hint="Used for new medical record numbers.">
              <input className={inputClass} value={form.mrn_prefix} onChange={set("mrn_prefix")} maxLength={8} />
            </Field>
            <Field label="Idle timeout (minutes)" hint="Shared workstations lock after this.">
              <input
                type="number"
                min={5}
                max={60}
                className={inputClass}
                value={form.idle_timeout_minutes}
                onChange={set("idle_timeout_minutes")}
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Longest session (hours)" hint="One shift. After this the person signs in again.">
              <input
                type="number"
                min={1}
                max={24}
                className={inputClass}
                value={form.absolute_session_hours ?? 12}
                onChange={set("absolute_session_hours")}
              />
            </Field>
            <Field label="MFA grace (days)" hint="New staff may work this long before MFA is enforced.">
              <input
                type="number"
                min={0}
                max={30}
                className={inputClass}
                value={form.mfa_grace_days ?? 7}
                onChange={set("mfa_grace_days")}
              />
            </Field>
            <Field label="Failed sign-ins before lockout">
              <input
                type="number"
                min={3}
                max={10}
                className={inputClass}
                value={form.lockout_attempts ?? 5}
                onChange={set("lockout_attempts")}
              />
            </Field>
            <Field label="Lockout duration (minutes)">
              <input
                type="number"
                min={5}
                max={120}
                className={inputClass}
                value={form.lockout_minutes ?? 15}
                onChange={set("lockout_minutes")}
              />
            </Field>
          </div>

          <label className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/40 p-3">
            <input
              type="checkbox"
              checked={!!form.require_mfa}
              onChange={(event) => setForm((prev) => ({ ...prev, require_mfa: event.target.checked }))}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              <span className="block text-[12.5px] font-medium text-foreground">
                Require multi-factor authentication
              </span>
              <span className="block text-[11.5px] leading-relaxed text-muted-foreground">
                Administrators, the medical director, finance and HMO officers are stopped from opening
                any record until they enrol. Other roles may work during the grace period but cannot
                open patient records. Staff enrol an authenticator app or a mobile number from their security page; this
                facility decides who must have one.
              </span>
            </span>
          </label>

          <div className="space-y-2.5 rounded-lg border border-border p-3">
            <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              Laboratory policy
            </p>
            <label className="flex items-start gap-2.5">
              <input
                type="checkbox"
                checked={!!form.lab_pay_before_service}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, lab_pay_before_service: event.target.checked }))
                }
                className="mt-0.5 h-4 w-4"
              />
              <span className="text-[12px] leading-relaxed text-foreground">
                Collect only after the charge is paid
                <span className="block text-[11.5px] text-muted-foreground">
                  An urgent or STAT order may still be collected with a stated override reason.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2.5">
              <input
                type="checkbox"
                checked={!!form.lab_second_person_validation}
                onChange={(event) =>
                  setForm((prev) => ({
                    ...prev,
                    lab_second_person_validation: event.target.checked,
                  }))
                }
                className="mt-0.5 h-4 w-4"
              />
              <span className="text-[12px] leading-relaxed text-foreground">
                Require a second scientist to validate
                <span className="block text-[11.5px] text-muted-foreground">
                  The person who entered a result cannot validate it themselves.
                </span>
              </span>
            </label>
            <Field label="Critical escalation window (minutes)" hint="Unacknowledged critical results escalate to the clinic lead.">
              <input
                type="number"
                min={5}
                max={240}
                className={inputClass}
                value={form.critical_escalation_minutes ?? 30}
                onChange={set("critical_escalation_minutes")}
              />
            </Field>
          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={busy}>
              {busy ? "Saving..." : "Save settings"}
            </Button>
          </div>
        </form>
      </Panel>

      <SubscriptionPanel />

      <Panel title="Two-factor authentication">
        <div className="space-y-3 p-4">
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            Set up an authenticator app or text messages in your MFA settings. Enrolment is recorded on your staff
            profile automatically, so the facility can see who has completed it.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/mfa"
              className="inline-flex h-9 items-center rounded-lg border border-border bg-card px-3.5 text-[12.5px] font-medium text-foreground hover:bg-muted"
            >
              <ShieldCheck className="mr-1.5 h-3.5 w-3.5" strokeWidth={1.75} />
              Open MFA settings
            </Link>
            <Button variant="outline" onClick={attestNow}>
              I have completed setup
            </Button>
            <StatusPill tone={data?.settings?.require_mfa ? "warning" : "neutral"}>
              {data?.settings?.require_mfa ? "policy: required" : "policy: optional"}
            </StatusPill>
          </div>
        </div>
      </Panel>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Facility settings · HospitalOS</title>
      <SettingsPage />
    </>
  );
}
