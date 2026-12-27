"use client";

import { useParams } from "next/navigation";
import Link from "next/link";
import ComplaintDetail from "@/components/portal-desk/service/ComplaintDetail";

function ComplaintPage() {
  const { complaintId } = useParams();
  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 px-5 py-8 lg:py-10">
      <Link href="/complaints" className="text-[13px] font-medium text-primary underline">
        All complaints
      </Link>
      <ComplaintDetail key={complaintId} complaintId={complaintId} />
    </div>
  );
}

export default ComplaintPage;
