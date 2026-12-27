import { useState } from "react";
import Link from "next/link";
import PortalError from "@/components/portal/PortalError";
import SurveyForm from "@/components/portal/service/SurveyForm";
import { useFeedback } from "@/lib/portal/useService";
import { withSearch } from "@/lib/href";

export default function FeedbackView({ person }) {
  const { data, error } = useFeedback(person.id);
  const [thanks, setThanks] = useState(false);
  if (error && !data) return <PortalError error={error} />;
  if (!data) return <div className="h-64 animate-pulse rounded-xl bg-muted" />;
  return (
    <>
      {thanks && <p role="status" className="rounded-xl bg-accent px-4 py-3">Thank you. Your feedback has been sent.</p>}
      {data.surveys.map((survey) => (
        <SurveyForm key={survey.id} person={person} survey={survey} onDone={() => setThanks(true)} />
      ))}
      {!data.surveys.length && !thanks && <p>There is nothing to answer now. We ask you after each visit.</p>}
      <p className="text-[15px]">
        Something went wrong?{" "}
        <Link href={withSearch("/portal/complaints", { person: person.id })} className="font-medium text-primary underline">
          Make a complaint
        </Link>{" "}
        and we will answer you.
      </p>
    </>
  );
}
