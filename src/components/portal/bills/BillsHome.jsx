import Link from "next/link";
import BalanceCard from "@/components/portal/bills/BalanceCard";
import BillList from "@/components/portal/bills/BillList";
import CoverCard from "@/components/portal/bills/CoverCard";
import OwnAccount from "@/components/portal/bills/OwnAccount";
import PackageList from "@/components/portal/bills/PackageList";
import PaymentAlerts from "@/components/portal/bills/PaymentAlerts";
import PrivateLock from "@/components/portal/PrivateLock";
import { withSearch } from "@/lib/href";

export default function BillsHome({ person, account }) {
  return (
    <>
      {account.notes.map((note) => (
        <p key={note} className="rounded-xl bg-muted px-4 py-3 text-[15px]">
          {note}
        </p>
      ))}
      <PaymentAlerts attempts={account.attempts} phone={account.phone} />
      <BalanceCard person={person} account={account} />
      <Link href={withSearch("/portal/receipts", { person: person.id })} className="flex min-h-12 items-center rounded-xl border border-border bg-card px-4 py-3 text-[17px] font-medium text-primary underline">
        Receipts, statements and refunds
      </Link>
      <BillList person={person} bills={account.bills} />
      <PrivateLock lock={account.lock} />
      <PackageList person={person} packages={account.packages} />
      <CoverCard cover={account.cover} approvals={account.approvals} />
      <OwnAccount person={person} account={account} />
    </>
  );
}
