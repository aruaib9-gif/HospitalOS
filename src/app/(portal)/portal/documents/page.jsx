"use client";

import DocumentsView from "@/components/portal/DocumentsView";
import FullAccessPage from "@/components/portal/FullAccessPage";

const Page = () => <FullAccessPage title="Documents">{(person) => <DocumentsView person={person} />}</FullAccessPage>;

export default Page;
