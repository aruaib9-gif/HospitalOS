"use client";

import { useParams } from "next/navigation";
import BillsPage from "@/components/portal/bills/BillsPage";
import PackageDetail from "@/components/portal/bills/PackageDetail";

function PackageRoute() {
  const { packageId } = useParams();
  return <BillsPage title="Your package">{(person, account) => <PackageDetail person={person} account={account} packageId={packageId} />}</BillsPage>;
}

export default PackageRoute;
