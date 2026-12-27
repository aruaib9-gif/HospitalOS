"use client";

import RequestList from "@/components/portal-desk/service/RequestList";
import PageHeader from "@/components/ui-kit/PageHeader";

const Page = () => (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-5 py-8 lg:py-10">
      <PageHeader title="Data requests" description="Copies, corrections, limits, deletions and reports that patients asked for. The soonest deadline is first." />
      <RequestList />
    </div>
  );

export default Page;
