// Where a certificate's QR code leads. No sign-in, four facts.
import { CircleCheck, CircleX } from "lucide-react";
import { longDay } from "@/lib/portal/dates";
import { getDb } from "@/server/db/store";
import { findCertificate } from "@/server/portal/certificate";

export const dynamic = "force-dynamic";
export const metadata = { title: "Certificate check" };

export default async function VerifyPage({ params }) {
  const result = await findCertificate(getDb(), (await params).token);
  const valid = !!result?.valid;
  const Icon = valid ? CircleCheck : CircleX;
  return (
    <main className="mx-auto max-w-md px-5 py-14 text-[16px]">
      <Icon className={valid ? "h-12 w-12 text-[hsl(var(--success))]" : "h-12 w-12 text-destructive"} aria-hidden="true" />
      <h1 className="mt-4 text-[30px] font-semibold leading-tight">{valid ? "Valid" : "Not valid"}</h1>
      {!result && <p className="mt-2 text-muted-foreground">No certificate matches this code.</p>}
      {result && (
        <dl className="mt-6 divide-y divide-border rounded-xl border border-border bg-card">
          {[["Name", result.name], ["Document", result.kind], ["Date", longDay(result.date)]].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 px-4 py-3">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </main>
  );
}
