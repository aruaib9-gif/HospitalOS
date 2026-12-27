"use client";

import PersonPage from "@/components/portal/PersonPage";
import ComplaintsView from "@/components/portal/service/ComplaintsView";

const Page = () => <PersonPage title="Complaints">{(person) => <ComplaintsView person={person} />}</PersonPage>;

export default Page;
