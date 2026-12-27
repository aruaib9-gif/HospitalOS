"use client";

import { useSearchParams } from "next/navigation";
import BillsPage from "@/components/portal/bills/BillsPage";
import PayForm from "@/components/portal/bills/PayForm";

function PayRoute() {
  const params = useSearchParams();
  const kind = ["bills", "deposit", "instalment"].includes(params.get("kind")) ? params.get("kind") : "bills";
  const target = params.get("target") || "all";
  const naira = Number(params.get("naira")) > 0 ? Number(params.get("naira")) : undefined;
  return <BillsPage title={kind === "deposit" ? "Add to deposit" : "Pay"}>{(person, account) => <PayForm person={person} account={account} pay={{ kind, target, naira }} />}</BillsPage>;
}

export default PayRoute;
