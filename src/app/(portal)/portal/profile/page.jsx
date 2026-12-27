"use client";

import PersonPage from "@/components/portal/PersonPage";
import ProfileView from "@/components/portal/ProfileView";

const Page = () => <PersonPage title="Profile">{(person) => <ProfileView person={person} />}</PersonPage>;

export default Page;
