import Link from "next/link";
import StatementForm from "@/components/portal/bills/StatementForm";
import DownloadButton from "@/components/portal/DownloadButton";
import RecordList from "@/components/portal/RecordList";
import { formatDateTime, formatMoney } from "@/lib/hospital/format";
import { downloadReceipt } from "@/lib/portal/portalBills";
import { withSearch } from "@/lib/href";

export default function ReceiptsView({ person, account }) {
  const refunding = new Set(account.refunds.filter((r) => r.state !== "rejected").map((r) => r.receipt));
  return (
    <>
      <StatementForm person={person} />
      <RecordList
        title="Receipts"
        empty="No payments yet."
        items={account.receipts}
        render={(r) => (
          <>
            <p className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="tnum text-[17px] font-medium">{formatMoney(r.total_kobo)}</span>
              <span className="text-[15px] text-muted-foreground">{formatDateTime(r.at)}</span>
            </p>
            <p className="text-[15px]">
              {r.number}. Paid by {r.payer}, {r.how}
            </p>
            <p className="text-[15px] text-muted-foreground">{r.lines.map((l) => l.name).join(", ")}</p>
            <DownloadButton serverFn={downloadReceipt} request={{ patientId: person.id, receiptId: r.id }} label="Download receipt" />
            {r.number && !refunding.has(r.number) && (
              <Link href={withSearch("/portal/messages/new", { person: person.id, refund: r.number })} className="inline-flex h-11 items-center text-[16px] font-medium text-primary underline">
                Ask for a refund
              </Link>
            )}
          </>
        )}
      />
      <RecordList
        title="Refunds"
        empty={`No refunds. To ask for one, use the link on the receipt, visit the cashier${account.phone ? ` or call ${account.phone}` : ""}.`}
        items={account.refunds}
        render={(r) => (
          <>
            <p className="tnum text-[17px] font-medium">{formatMoney(r.amount_kobo)}</p>
            <p>{r.text}</p>
            <p className="text-[15px] text-muted-foreground">
              {formatDateTime(r.at)}
              {r.receipt && `, for receipt ${r.receipt}`}
            </p>
          </>
        )}
      />
    </>
  );
}
