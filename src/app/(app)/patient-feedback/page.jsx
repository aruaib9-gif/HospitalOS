"use client";

import FeedbackReport from "@/components/portal-desk/service/FeedbackReport";
import PageHeader from "@/components/ui-kit/PageHeader";

const Page = () => (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-5 py-8 lg:py-10">
      <PageHeader title="Visit feedback" description="What patients said after their visits." />
      <FeedbackReport />
    </div>
  );

export default Page;
