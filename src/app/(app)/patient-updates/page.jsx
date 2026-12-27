"use client";

import SubmissionList from "@/components/portal-desk/SubmissionList";
import CorrectionList from "@/components/portal-desk/service/CorrectionList";
import PageHeader from "@/components/ui-kit/PageHeader";

const Page = () => (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-5 py-8 lg:py-10">
      <PageHeader title="Patient updates" description="Health news, documents and corrections patients sent from the portal. Nothing reaches the clinical record until you accept it." />
      <CorrectionList />
      <SubmissionList group="health" title="Waiting for review" empty="Nothing is waiting." />
    </div>
  );

export default Page;
