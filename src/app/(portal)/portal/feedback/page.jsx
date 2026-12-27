"use client";

import PersonPage from "@/components/portal/PersonPage";
import FeedbackView from "@/components/portal/service/FeedbackView";

const Page = () => <PersonPage title="Feedback">{(person) => <FeedbackView person={person} />}</PersonPage>;

export default Page;
