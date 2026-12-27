"use client";

import BillsPage from "@/components/portal/bills/BillsPage";
import ReceiptsView from "@/components/portal/bills/ReceiptsView";

const Page = () => <BillsPage title="Receipts and statements">{(person, account) => <ReceiptsView person={person} account={account} />}</BillsPage>;

export default Page;
