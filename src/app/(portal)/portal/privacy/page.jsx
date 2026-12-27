"use client";

import PersonPage from "@/components/portal/PersonPage";
import PrivacyView from "@/components/portal/PrivacyView";

const Page = () => <PersonPage title="Privacy and consent">{(person) => <PrivacyView person={person} />}</PersonPage>;

export default Page;
