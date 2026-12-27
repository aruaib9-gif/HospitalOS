"use client";

import { useParams } from "next/navigation";
import Link from "next/link";
import InboxConversation from "@/components/portal-desk/service/InboxConversation";

function InboxConversationPage() {
  const { conversationId } = useParams();
  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 px-5 py-8 lg:py-10">
      <Link href="/patient-messages" className="text-[13px] font-medium text-primary underline">
        All messages
      </Link>
      <InboxConversation key={conversationId} conversationId={conversationId} />
    </div>
  );
}

export default InboxConversationPage;
