"use client";

import { useQuery } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import BankAccountPanel from "@/components/portal-desk/BankAccountPanel";
import PaymentSetupForm from "@/components/portal-desk/PaymentSetupForm";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PageHeader from "@/components/ui-kit/PageHeader";
import { getPaymentSetup } from "@/lib/hospital/paymentSetup";

function PaymentSetupPage() {
  const load = useAction(getPaymentSetup);
  const { data, error } = useQuery({ queryKey: ["hos", "payment-setup"], queryFn: () => load() });
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-5 py-8 lg:py-10">
      <PageHeader title="Online payments" description="Let patients pay from the portal by card, bank transfer or USSD." />
      <ErrorNote error={error} />
      {!data && !error && <div className="h-64 animate-pulse rounded-xl bg-muted" />}
      {data && (
        <>
          <BankAccountPanel setup={data} />
          <PaymentSetupForm setup={data} />
        </>
      )}
    </div>
  );
}

export default PaymentSetupPage;
