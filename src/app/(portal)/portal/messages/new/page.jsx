"use client";

import { useSearchParams } from "next/navigation";
import PersonPage from "@/components/portal/PersonPage";
import MessageForm from "@/components/portal/service/MessageForm";

function NewMessage() {
  const refund = (useSearchParams().get("refund") || "").slice(0, 40); // Set when they ask for a refund from their receipts.
  return <PersonPage title={refund ? "Ask for a refund" : "New message"}>{(person) => <MessageForm person={person} refund={refund} />}</PersonPage>;
}

export default NewMessage;
