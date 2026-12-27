import { useEffect, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import DownloadButton from "@/components/portal/DownloadButton";
import PortalError from "@/components/portal/PortalError";
import { formatMoney } from "@/lib/hospital/format";
import { downloadReceipt } from "@/lib/portal/portalBills";
import { cameBack } from "@/lib/portal/portalPay";
import { usePayment, usePortalAction } from "@/lib/portal/usePortal";
import { withSearch } from "@/lib/href";

const WORDS = {
  started: ["Payment not finished", "You have not completed this payment. No money has been recorded."],
  confirming: ["Confirming payment…", "We are waiting for the payment company to tell us. This usually takes under a minute. Please do not pay again."],
  unconfirmed: ["Not confirmed. Contact the cashier", "We have not heard from the payment company. If money left your account, give the cashier the reference below."],
  failed: ["Payment did not go through", "Nothing was recorded. You can try again."],
  cancelled: ["Payment stopped", "You stopped this payment. Nothing was recorded."],
  paid: ["Payment received", ""],
};
const FAST_FOR = 180_000;

export default function PaymentStatus({ reference, returned, cancelled }) {
  const queryClient = useQueryClient();
  const back = usePortalAction(cameBack);
  const [opened] = useState(() => Date.now());
  const { data, error } = usePayment(reference, {
    // Quick at first, then gently: the server's reads are shared by everyone.
    refetchInterval: (query) => (query.state.data?.state === "confirming" ? (Date.now() - opened < FAST_FOR ? 5_000 : 30_000) : false),
  });
  const { mutate } = back;
  useEffect(() => {
    if (returned) mutate({ reference, cancelled });
  }, [returned, cancelled, reference, mutate]);
  const paid = data?.state === "paid";
  useEffect(() => {
    if (paid) queryClient.invalidateQueries({ queryKey: ["portal", "bills"] });
  }, [paid, queryClient]);

  if (error && !data) return <PortalError error={error} />;
  if (!data) return <div className="h-48 animate-pulse rounded-xl bg-muted" />;
  // Between coming back and the server noting it, the payer must not read "not finished".
  const state = returned && !cancelled && data.state === "started" ? "confirming" : data.state;
  const [title, text] = WORDS[state];

  return (
    <>
      <section aria-live="polite" className="rounded-xl border border-border bg-card p-5">
        <h1 className="text-[24px] font-semibold leading-tight">{title}</h1>
        <p className="tnum mt-1 text-[20px]">{formatMoney(data.amount_kobo)}</p>
        <p>For {data.person.name}</p>
        {text && <p className="mt-3">{text}</p>}
        {paid && <p className="mt-3">Receipt {data.receipt}</p>}
        {state === "unconfirmed" && data.phone && <p className="mt-2">Call {data.phone}.</p>}
        <p className="mt-3 break-all text-[15px] text-muted-foreground">
          {data.gateway} reference {data.reference}
        </p>
        {paid && <DownloadButton serverFn={downloadReceipt} request={{ patientId: data.person.id, receiptId: data.receipt_id }} label="Download receipt" />}
        {state === "started" && data.url && (
          <a href={data.url} className="mt-4 flex h-12 items-center justify-center rounded-lg bg-primary px-5 text-[17px] font-medium text-primary-foreground">
            Finish paying
          </a>
        )}
      </section>
      <PortalError error={back.error} />
      <Link href={withSearch("/portal/bills", { person: data.person.id })} className="inline-flex h-11 items-center text-[16px] font-medium text-primary underline">
        Go to bills
      </Link>
    </>
  );
}
