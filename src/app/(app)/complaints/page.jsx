"use client";

import Link from "next/link";
import ComplaintList from "@/components/portal-desk/service/ComplaintList";
import PageHeader from "@/components/ui-kit/PageHeader";

const Page = () => (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-5 py-8 lg:py-10">
      <PageHeader title="Complaints" description="Sent from the patient portal, with the next date you promised." />
      <Link href="/patient-feedback" className="inline-block text-[13px] font-medium text-primary underline">
        Visit feedback
      </Link>
      <ComplaintList />
    </div>
  );

export default Page;
