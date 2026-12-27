"use client";

import PersonPage from "@/components/portal/PersonPage";
import MessagesList from "@/components/portal/service/MessagesList";

const Page = () => <PersonPage title="Messages">{(person) => <MessagesList person={person} />}</PersonPage>;

export default Page;
