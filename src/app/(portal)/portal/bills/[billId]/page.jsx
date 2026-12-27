"use client";

import { useParams } from "next/navigation";
import BillDetail from "@/components/portal/bills/BillDetail";
import BillsPage from "@/components/portal/bills/BillsPage";

function BillRoute() {
  const { billId } = useParams();
  return <BillsPage title="Your bill">{(person, account) => <BillDetail person={person} account={account} billId={billId} />}</BillsPage>;
}

export default BillRoute;
