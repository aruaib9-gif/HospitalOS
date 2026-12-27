"use client";

import BillsHome from "@/components/portal/bills/BillsHome";
import BillsPage from "@/components/portal/bills/BillsPage";

const Page = () => (
    <BillsPage title="Bills and payments" back={false}>
      {(person, account) => <BillsHome person={person} account={account} />}
    </BillsPage>
  );

export default Page;
