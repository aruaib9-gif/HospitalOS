"use client";

import WorkforceNav from "@/components/workforce/WorkforceNav";
import { useWorkspace } from "@/lib/hospital/queries";

function WorkforceLayout({ children }) {
  const { data } = useWorkspace();
  return (
    <div className="mx-auto w-full max-w-[1280px] space-y-5 px-4 py-6 sm:px-5 sm:py-7">
      <WorkforceNav permissions={data?.permissions || []} />
      {children}
    </div>
  );
}

export default function Layout({ children }) {
  return (
    <>
      <title>Workforce · HospitalOS</title>
      <WorkforceLayout>{children}</WorkforceLayout>
    </>
  );
}
