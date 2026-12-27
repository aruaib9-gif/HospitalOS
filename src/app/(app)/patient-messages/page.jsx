"use client";

import InboxList from "@/components/portal-desk/service/InboxList";
import PageHeader from "@/components/ui-kit/PageHeader";

const Page = () => (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-5 py-8 lg:py-10">
      <PageHeader title="Patient messages" description="Messages to your teams. Anyone in the team can answer." />
      <InboxList />
    </div>
  );

export default Page;
