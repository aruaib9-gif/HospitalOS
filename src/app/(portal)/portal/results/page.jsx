"use client";

import FullAccessPage from "@/components/portal/FullAccessPage";
import ResultsView from "@/components/portal/ResultsView";

const Page = () => <FullAccessPage title="Results">{(person) => <ResultsView person={person} />}</FullAccessPage>;

export default Page;
