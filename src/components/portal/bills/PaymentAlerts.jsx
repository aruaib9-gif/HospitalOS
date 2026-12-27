import Link from "next/link";
import { formatMoney } from "@/lib/hospital/format";

// Payments the gateway has not confirmed yet. Never called "paid".
export default function PaymentAlerts({ attempts, phone }) {
  if (!attempts.length) return null;
  return (
    <ul className="space-y-3">
      {attempts.map((a) => (
        <li key={a.id} className="rounded-xl bg-muted px-4 py-3">
          <p className="font-medium">
            {a.state === "confirming" ? "Confirming payment" : "Not confirmed. Contact the cashier"}, {formatMoney(a.amount_kobo)}
          </p>
          {a.state === "unconfirmed" && <p className="text-[15px]">We have not heard from the payment company. Please give the cashier this reference{phone && `, or call ${phone}`}.</p>}
          <p className="break-all text-[15px] text-muted-foreground">Reference {a.reference}</p>
          <Link href={`/portal/payment/${a.reference}`} className="inline-flex h-11 items-center text-[15px] font-medium text-primary underline">
            See this payment
          </Link>
        </li>
      ))}
    </ul>
  );
}
