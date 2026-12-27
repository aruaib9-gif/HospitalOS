"use client";

import { useParams } from "next/navigation";
import Link from "next/link";
import PersonPage from "@/components/portal/PersonPage";
import ConversationView from "@/components/portal/service/ConversationView";
import { withSearch } from "@/lib/href";

function ConversationPage() {
  const { conversationId } = useParams();
  return (
    <PersonPage title="Messages">
      {(person) => (
        <div className="space-y-3">
          <Link href={withSearch("/portal/messages", { person: person.id })} className="inline-flex h-11 items-center font-medium text-primary underline">
            All messages
          </Link>
          <ConversationView person={person} conversationId={conversationId} />
        </div>
      )}
    </PersonPage>
  );
}

export default ConversationPage;
