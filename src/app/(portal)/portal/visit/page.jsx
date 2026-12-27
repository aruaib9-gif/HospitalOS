"use client";

import LiveVisit from "@/components/portal/LiveVisit";
import PersonPage from "@/components/portal/PersonPage";

const Page = () => <PersonPage title="Today's visit">{(person) => <LiveVisit person={person} />}</PersonPage>;

export default Page;
