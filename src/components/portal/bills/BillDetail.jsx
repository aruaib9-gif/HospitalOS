import { billState } from "@/components/portal/bills/BillList";
import PayLink from "@/components/portal/bills/PayLink";
import DownloadButton from "@/components/portal/DownloadButton";
import PrivateLock from "@/components/portal/PrivateLock";
import { dayOf } from "@/lib/hospital/accountCore";
import { formatMoney } from "@/lib/hospital/format";
import { longDay } from "@/lib/portal/dates";
import { downloadBill } from "@/lib/portal/portalBills";

const Row = ({ label, kobo, strong }) => (
  <div className={`flex justify-between gap-4 ${strong ? "text-[18px] font-semibold" : ""}`}>
    <dt>{label}</dt>
    <dd className="tnum">{formatMoney(kobo)}</dd>
  </div>
);

function Line({ line }) {
  return (
    <li className="px-4 py-3">
      <p className="flex justify-between gap-4">
        <span className="font-medium">{line.name}</span>
        <span className="tnum">{formatMoney(line.full_kobo)}</span>
      </p>
      {line.quantity > 1 && (
        <p className="text-[15px] text-muted-foreground">
          {line.quantity} at {formatMoney(line.unit_kobo)} each
        </p>
      )}
      {line.covered_by && (
        <p className="text-[15px]">
          {formatMoney(line.covered_kobo)} covered by {line.covered_by}
          {line.claimed && ", claimed"}
        </p>
      )}
      {line.me_kobo > 0 && (
        <p className="text-[15px]">
          {formatMoney(line.me_kobo)} from you, {line.status === "paid" ? "paid" : "due"}
        </p>
      )}
    </li>
  );
}

export default function BillDetail({ person, account, billId }) {
  const bill = account.bills.find((b) => b.id === billId);
  if (!bill) return <p>We cannot find this bill. Go back to Bills and choose it again.</p>;
  return (
    <>
      <div>
        <h2 className="text-[20px] font-semibold">Bill, {longDay(dayOf(bill.at))}</h2>
        <p className="text-[15px] text-muted-foreground">{bill.numbers.join(", ")}</p>
        <p className="mt-1 text-[18px] font-medium">{billState(bill)}</p>
        {bill.unconfirmed && !bill.confirming && (
          <p className="mt-2 rounded-xl bg-muted px-4 py-3 text-[15px]">
            Not confirmed. Contact the cashier{account.phone && ` or call ${account.phone}`} and give this reference: <span className="break-all">{bill.unconfirmed}</span>
          </p>
        )}
      </div>
      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {bill.lines.map((line, index) => (
          <Line key={`${line.name}-${index}`} line={line} />
        ))}
      </ul>
      {bill.hidden && <PrivateLock lock={account.lock} />}
      <dl className="space-y-2">
        {bill.covered_kobo > 0 && <Row label="Paid by cover or package" kobo={bill.covered_kobo} />}
        {bill.discount_kobo > 0 && <Row label="Discount" kobo={-bill.discount_kobo} />}
        <Row label="Your part" kobo={bill.total_kobo} />
        <Row label="Paid so far" kobo={bill.paid_kobo} />
        <Row label="Left to pay" kobo={bill.balance_kobo} strong />
      </dl>
      {bill.balance_kobo > 0 && !bill.confirming && account.providers.length > 0 && (
        <PayLink person={person} pay={{ kind: "bills", target: bill.id }}>
          Pay {formatMoney(bill.balance_kobo)}
        </PayLink>
      )}
      <DownloadButton serverFn={downloadBill} request={{ patientId: person.id, billId: bill.id }} label="Download this bill" />
    </>
  );
}
