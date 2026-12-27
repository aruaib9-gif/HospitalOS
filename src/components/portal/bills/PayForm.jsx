import { useState } from "react";
import Choice from "@/components/portal/bills/Choice";
import PortalError from "@/components/portal/PortalError";
import TextField from "@/components/portal/TextField";
import Button from "@/components/ui-kit/Button";
import { formatMoney } from "@/lib/hospital/format";
import { startPayment } from "@/lib/portal/portalPay";
import { usePortalAction } from "@/lib/portal/usePortal";

const METHODS = [
  { value: "card", label: "Card", hint: "Debit or credit card" },
  { value: "bank_transfer", label: "Bank transfer", hint: "You get an account number for this payment" },
  { value: "ussd", label: "USSD", hint: "Dial a code from your bank. No internet needed on that phone" },
];
const PROVIDERS = { paystack: "Paystack", flutterwave: "Flutterwave" };

function amountFor(account, { kind, target }) {
  if (kind === "instalment") return account.packages.flatMap((p) => p.instalments).find((i) => i.id === target)?.left_kobo || 0;
  return account.bills.filter((b) => target === "all" || b.id === target).reduce((sum, b) => sum + b.balance_kobo, 0);
}

export default function PayForm({ person, account, pay }) {
  const deposit = pay.kind === "deposit";
  const [naira, setNaira] = useState(pay.naira ? String(pay.naira) : "");
  const [method, setMethod] = useState("card");
  const [provider, setProvider] = useState(account.providers[0]);
  const start = usePortalAction(startPayment, ({ url }) => window.location.assign(url));
  const amount = deposit ? Math.round(Number(naira) * 100) || 0 : amountFor(account, pay);

  if (!account.providers.length) return <p className="rounded-xl bg-muted px-4 py-3">This hospital does not take online payments yet. Please pay at the cashier.</p>;
  if (!deposit && amount <= 0) return <p className="rounded-xl bg-muted px-4 py-3">There is nothing to pay here.</p>;

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        start.mutate({ patientId: person.id, kind: pay.kind, target: pay.target, amountKobo: amount, method, provider });
      }}
    >
      {deposit ? (
        <div>
          <TextField label="How much do you want to add? (naira)" inputMode="decimal" type="number" min="100" max="10000000" step="0.01" required value={naira} onChange={(event) => setNaira(event.target.value)} />
          <p className="mt-2 text-[15px] text-muted-foreground">The hospital holds this for {person.name} and uses it for later bills.</p>
        </div>
      ) : (
        <div>
          <p>You are paying for {person.name}</p>
          <p className="tnum text-[32px] font-semibold leading-tight">{formatMoney(amount)}</p>
        </div>
      )}
      <Choice legend="How do you want to pay?" name="method" value={method} options={METHODS} onChange={setMethod} />
      {account.providers.length > 1 && <Choice legend="Pay through" name="provider" value={provider} options={account.providers.map((p) => ({ value: p, label: PROVIDERS[p] }))} onChange={setProvider} />}
      <PortalError error={start.error} />
      <Button type="submit" className="h-14 w-full text-[17px]" disabled={start.isPending || start.isSuccess || amount <= 0}>
        {start.isPending || start.isSuccess ? "Opening the payment page" : `Continue to ${PROVIDERS[provider]}`}
      </Button>
      <p className="text-[15px] text-muted-foreground">You enter card details on {PROVIDERS[provider]}&apos;s page. The hospital never sees or keeps them.</p>
    </form>
  );
}
