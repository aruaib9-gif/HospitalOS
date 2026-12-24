import { useState } from "react";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import SelectField from "@/components/ui/select-field";

const PERIODS = [1, 3, 6, 12];
const money = (kobo) => `₦${((kobo || 0) / 100).toLocaleString("en-NG")}`;

export default function PayPanel({ data, onPay, busy, error }) {
  const [months, setMonths] = useState("1");
  const plan = data?.plan;
  const vatPercent = plan?.vat_percent ?? 7.5;

  const base = (plan?.price_kobo || 0) * (Number(months) || 1);
  const vat = Math.round((base * vatPercent) / 100);

  if (!data?.managed) {
    return (
      <Panel title="Pay online">
        <p className="p-4 text-[11.5px] leading-relaxed text-muted-foreground">
          The platform operator assigns this facility's plan. Once a plan is assigned, renewal can be
          paid here by card.
        </p>
      </Panel>
    );
  }

  return (
    <Panel title="Pay online" meta={data.paymentsReady ? "Card" : "Not configured"}>
      <div className="space-y-3 p-4">
        <ErrorNote error={error} />

        <div className="grid grid-cols-2 gap-3">
          <Field label="Period">
            <SelectField
              className={inputClass}
              value={months}
              onChange={(event) => setMonths(event.target.value)}
            >
              {PERIODS.map((m) => (
                <option key={m} value={m}>
                  {m} month{m === 1 ? "" : "s"}
                </option>
              ))}
            </SelectField>
          </Field>
          <Field label="Due today" hint={`Includes ${vatPercent}% VAT`}>
            <p className="pt-2 font-heading text-[15px] font-semibold tnum">{money(base + vat)}</p>
          </Field>
        </div>

        {!data.paymentsReady ? (
          <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
            Card payments are not live yet: the platform operator must add the payment provider's
            secret key. Until then the operator can renew the subscription directly.
          </p>
        ) : (
          <Button onClick={() => onPay(Number(months))} disabled={busy} className="w-full">
            {busy ? "Opening secure checkout…" : `Pay ${money(base + vat)} by card`}
          </Button>
        )}

        <p className="text-[10.5px] leading-relaxed text-muted-foreground">
          You leave this app for the provider's secure page. The subscription only changes after the
          payment is verified on our server, never because a browser said it succeeded.
        </p>
      </div>
    </Panel>
  );
}