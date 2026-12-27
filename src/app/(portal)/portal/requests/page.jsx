"use client";

import PersonPage from "@/components/portal/PersonPage";
import RequestsView from "@/components/portal/service/RequestsView";

const Page = () => <PersonPage title="My data requests">{(person) => <RequestsView person={person} />}</PersonPage>;

export default Page;
