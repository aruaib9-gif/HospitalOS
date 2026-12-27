"use client";

import { useParams, useSearchParams } from "next/navigation";
import PaymentStatus from "@/components/portal/bills/PaymentStatus";

// Both gateways send the browser back here. What they add to the address only
// says that the payer is back, never that the money arrived.
function PaymentRoute() {
  const { reference } = useParams();
  const params = useSearchParams();
  const status = params.get("status");
  const trxref = params.get("reference") || params.get("trxref") || params.get("tx_ref");
  return <PaymentStatus reference={reference} returned={!!(status || trxref)} cancelled={status === "cancelled"} />;
}

export default PaymentRoute;
