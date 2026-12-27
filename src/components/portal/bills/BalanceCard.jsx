import PayLink from "@/components/portal/bills/PayLink";
import { formatMoney } from "@/lib/hospital/format";
import { longDay } from "@/lib/portal/dates";

export default function BalanceCard({ person, account }) {
  const { summary, upcoming, providers, phone } = account;
  const online = providers.length > 0;
  const next = upcoming[0];
  const waiting = account.bills.some((b) => b.confirming);
  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <p className="text-[15px] text-muted-foreground">To pay now</p>
      <p className="tnum text-[32px] font-semibold leading-tight">{formatMoney(summary.due_kobo)}</p>
      {summary.due_kobo > 0 && online && !waiting && (
        <div className="mt-4">
          <PayLink person={person} pay={{ kind: "bills" }}>
            Pay all now
          </PayLink>
        </div>
      )}
      <dl className="mt-5 space-y-3 border-t border-border pt-4 text-[16px]">
        <div className="flex justify-between gap-4">
          <dt>Deposit held for {person.relation === "self" ? "you" : person.name}</dt>
          <dd className="tnum font-medium">{formatMoney(summary.deposit_kobo)}</dd>
        </div>
        {account.packages.length > 0 && (
          <div className="flex justify-between gap-4">
            <dt>Left to pay on packages</dt>
            <dd className="tnum font-medium">{formatMoney(summary.package_kobo)}</dd>
          </div>
        )}
        {next && (
          <div className="flex justify-between gap-4">
            <dt>Next instalment, {longDay(next.due_date)}</dt>
            <dd className="tnum font-medium">{formatMoney(next.amount_kobo)}</dd>
          </div>
        )}
      </dl>
      {online ? (
        <div className="mt-4">
          <PayLink person={person} pay={{ kind: "deposit" }} quiet>
            Add to deposit
          </PayLink>
        </div>
      ) : (
        <p className="mt-4 text-[15px] text-muted-foreground">Please pay at the hospital cashier. This hospital does not take online payments yet.{phone && ` Questions? Call ${phone}.`}</p>
      )}
    </section>
  );
}
