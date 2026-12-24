import Link from "next/link";
import { ShieldAlert } from "lucide-react";

// Shown in place of the workspace when the facility's policy withholds records
// until a second factor is enrolled. The server refuses the same calls, so this
// screen is the explanation, not the control.
export default function MfaRequired({ message }) {
  return (
    <div className="mx-auto w-full max-w-[560px] px-5 py-16">
      <div className="rounded-xl border border-[hsl(var(--warning))]/30 bg-card p-6">
        <span className="grid h-10 w-10 place-items-center rounded-full bg-[hsl(var(--warning))]/10 text-[hsl(var(--warning))]">
          <ShieldAlert className="h-5 w-5" strokeWidth={1.75} />
        </span>
        <h1 className="mt-4 font-heading text-[19px] font-semibold tracking-[-0.02em]">
          Set up two-factor authentication
        </h1>
        <p className="mt-2 text-[12.5px] leading-relaxed text-muted-foreground">
          {message ||
            "This facility requires a second factor before patient records can be opened."}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Link
            href="/mfa"
            className="inline-flex h-9 items-center rounded-lg bg-primary px-3.5 text-[12.5px] font-medium text-primary-foreground hover:bg-primary/90"
          >
            Set up now
          </Link>
          <Link
            href="/security"
            className="inline-flex h-9 items-center rounded-lg border border-border px-3.5 text-[12.5px] font-medium hover:bg-muted"
          >
            My security
          </Link>
        </div>
        <p className="mt-4 text-[11.5px] leading-relaxed text-muted-foreground">
          Use an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password) or have codes texted to your phone.
          Ask your administrator if you have lost your phone.
        </p>
      </div>
    </div>
  );
}