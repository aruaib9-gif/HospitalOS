import Link from "next/link";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import Panel from "@/components/ui-kit/Panel";
import StatusPill from "@/components/ui-kit/StatusPill";
import { formatDateTime } from "@/lib/hospital/format";

// Where the second factor stands for this person: whether a second factor (app or text) is
// enrolled on the account, and what the facility's policy withholds until it is.
export default function MfaStatusCard({ mfa, policy }) {
  const enrolled = !!mfa?.enrolled_at;
  return (
    <Panel title="Two-factor authentication" meta={policy?.mandatory_role ? "required for your role" : ""}>
      <div className="space-y-3 px-5 py-4">
        <div className="flex items-start gap-3">
          <span
            className={
              enrolled
                ? "mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[hsl(var(--success))]/10 text-[hsl(var(--success))]"
                : "mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[hsl(var(--warning))]/10 text-[hsl(var(--warning))]"
            }
          >
            {enrolled ? (
              <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <ShieldAlert className="h-4 w-4" strokeWidth={1.75} />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-heading text-[13px] font-semibold">
                {enrolled ? "A second factor is enrolled" : "Not enrolled yet"}
              </p>
              {enrolled && <StatusPill tone="success">active</StatusPill>}
            </div>
            <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
              {enrolled
                ? `Enrolled ${formatDateTime(mfa.enrolled_at)}. You will be asked for a code when you sign in.`
                : policy?.require_mfa
                  ? `This facility requires a second factor. ${policy.mandatory_role ? "Your role cannot open any record until it is set up." : "Patient records stay closed until it is set up."}`
                  : "Your facility has not made a second factor mandatory, but you can add one."}
            </p>
            {mfa?.withheld && mfa?.message && (
              <p className="mt-2 rounded-lg border border-[hsl(var(--warning))]/30 bg-[hsl(var(--warning))]/[0.07] px-3 py-2 text-[11.5px] leading-relaxed text-[hsl(var(--warning))]">
                {mfa.message}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/mfa"
            className={
              enrolled
                ? "inline-flex h-8 items-center rounded-lg border border-border bg-card px-2.5 text-[12px] font-medium text-foreground hover:bg-muted"
                : "inline-flex h-8 items-center rounded-lg bg-primary px-2.5 text-[12px] font-medium text-primary-foreground hover:bg-primary/90"
            }
          >
            {enrolled ? "Manage" : "Set up now"}
          </Link>
          <span className="text-[11px] text-muted-foreground">
            Google Authenticator, Microsoft Authenticator, 1Password or any TOTP app.
          </span>
        </div>
      </div>
    </Panel>
  );
}