"use client";

import { useParams } from "next/navigation";
import Link from "next/link";
import RequestDetail from "@/components/portal-desk/service/RequestDetail";

function RequestPage() {
  const { requestId } = useParams();
  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 px-5 py-8 lg:py-10">
      <Link href="/data-requests" className="text-[13px] font-medium text-primary underline">
        All data requests
      </Link>
      <RequestDetail key={requestId} requestId={requestId} />
    </div>
  );
}

export default RequestPage;
