"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAction } from "@/lib/rpc";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import PageHeader from "@/components/ui-kit/PageHeader";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import SubscriptionPanel from "@/components/admin/SubscriptionPanel";
import PayPanel from "@/components/admin/PayPanel";
import InvoicesPanel from "@/components/admin/InvoicesPanel";
import { useEntitlement } from "@/lib/hospital/queries";
import {
  confirmSubscriptionPayment,
  startSubscriptionCheckout,
} from "@/lib/hospital/subscription";


function SubscriptionPage() {
  const { data, isLoading, error } = useEntitlement();
  const verify = useSearchParams().get("verify") || undefined;
  const queryClient = useQueryClient();
  const start = useAction(startSubscriptionCheckout);
  const confirm = useAction(confirmSubscriptionPayment);

  const [busy, setBusy] = useState(false);
  const [payError, setPayError] = useState(null);

  // Returning from the provider: the reference is verified server-to-server.
  useEffect(() => {
    if (!verify) return;
    let cancelled = false;
    (async () => {
      setBusy(true);
      try {
        const result = await confirm({ data: { reference: verify } });
        if (cancelled) return;
        if (result.activated || result.duplicate) {
          toast.success("Payment verified. The subscription is active.");
        } else {
          toast.message(result.reason || "That payment is not confirmed yet.");
        }
        await queryClient.invalidateQueries({ queryKey: ["hos"] });
      } catch (err) {
        if (!cancelled) toast.error(err.message || "Could not confirm the payment.");
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [verify, confirm, queryClient]);

  async function pay(months) {
    setPayError(null);
    setBusy(true);
    try {
      const result = await start({
        data: { months: Number(months) || 1, origin: window.location.origin },
      });
      window.location.href = result.authorizationUrl;
    } catch (err) {
      setPayError(err);
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[900px] space-y-5 px-5 py-7">
      <PageHeader
        eyebrow="Administration"
        title="Subscription"
        description="Your plan, what it includes, how much of it you use, and the invoices behind it. A lapsed subscription never hides a patient's history."
      />

      {isLoading ? (
        <p className="text-[12.5px] text-muted-foreground">Loading subscription…</p>
      ) : error ? (
        <ErrorNote error={error} />
      ) : (
        <>
          <SubscriptionPanel />
          <div className="grid gap-4 md:grid-cols-2">
            <PayPanel data={data} onPay={pay} busy={busy} error={payError} />
            <InvoicesPanel
              invoices={data?.invoices}
              onPay={pay}
              busy={busy}
              canPay={!!data?.paymentsReady}
            />
          </div>
        </>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Subscription · HospitalOS</title>
      <Suspense fallback={null}>
        <SubscriptionPage />
      </Suspense>
    </>
  );
}
