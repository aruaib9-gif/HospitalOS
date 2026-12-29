import PayLink from "@/components/portal/bills/PayLink";
import PrivateLock from "@/components/portal/PrivateLock";
import { formatMoney } from "@/lib/hospital/format";
import { longDay } from "@/lib/portal/dates";

const STATE = { paid: "Paid", due: "Due now", upcoming: "Not due yet" };

export default function PackageDetail({ person, account, packageId }) {
  const pkg = account.packages.find((p) => p.id === packageId);
  if (!pkg) return <p>We cannot find this package. Go back to Bills and choose it again.</p>;
  const { next } = pkg;
  return (
    <>
      <div>
        <h2 className="text-[20px] font-semibold">{pkg.name}</h2>
        <p>{pkg.status === "ended" ? "This package has ended" : `Valid until ${longDay(pkg.valid_to)}`}</p>
      </div>
      {pkg.hidden ? (
        account.lock ? <PrivateLock lock={account.lock} /> : <p className="text-[15px] text-muted-foreground">What is included is private and is not shown here.</p>
      ) : (
        <section>
          <h3 className="text-[18px] font-semibold">What is included</h3>
          <ul className="mt-2 divide-y divide-border rounded-xl border border-border bg-card">
            {pkg.items.map((item) => (
              <li key={item.name} className="px-4 py-3">
                <p className="font-medium">{item.name}</p>
                <p className="tnum text-[15px]">
                  {item.used} used, {item.remaining} remaining of {item.quantity}
                </p>
                <div aria-hidden="true" className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full bg-primary" style={{ width: `${Math.min(100, (item.used / item.quantity) * 100)}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3 className="text-[18px] font-semibold">Payments</h3>
        <ul className="mt-2 divide-y divide-border rounded-xl border border-border bg-card">
          {pkg.instalments.map((i) => (
            <li key={i.id} className="flex flex-wrap justify-between gap-x-4 px-4 py-3">
              <span>
                <span className="block font-medium">{longDay(i.due_date)}</span>
                <span className="block text-[15px] text-muted-foreground">{i.confirming ? "Confirming payment" : STATE[i.state]}</span>
              </span>
              <span className="tnum font-medium">{formatMoney(i.amount_kobo)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 flex justify-between gap-4 text-[18px] font-semibold">
          <span>Left to pay</span>
          <span className="tnum">{formatMoney(pkg.balance_kobo)}</span>
        </p>
      </section>
      {next && !next.confirming && account.providers.length > 0 && (
        <PayLink person={person} pay={next.bill_id ? { kind: "bills", target: next.bill_id } : { kind: "instalment", target: next.id }}>
          Pay next instalment, {formatMoney(next.left_kobo)}
        </PayLink>
      )}
    </>
  );
}
