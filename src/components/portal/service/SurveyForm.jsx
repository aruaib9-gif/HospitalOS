import { useState } from "react";
import PortalError from "@/components/portal/PortalError";
import Choice from "@/components/portal/bills/Choice";
import TextArea from "@/components/portal/service/TextArea";
import Button from "@/components/ui-kit/Button";
import { longDay } from "@/lib/portal/dates";
import { answerSurvey } from "@/lib/portal/portalFeedback";
import { RATINGS } from "@/lib/portal/serviceCore";
import { usePortalAction } from "@/lib/portal/usePortal";

export default function SurveyForm({ person, survey, onDone }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const send = usePortalAction(answerSurvey, onDone);
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        send.mutate({ patientId: person.id, surveyId: survey.id, rating, comment, anonymous });
      }}
    >
      <Choice legend={`How was your visit to ${survey.clinic} on ${longDay(survey.day)}?`} name={`rating-${survey.id}`} value={rating} options={[5, 4, 3, 2, 1].map((n) => ({ value: n, label: RATINGS[n] }))} onChange={setRating} />
      <TextArea label="Anything you want to tell us? (optional)" rows={4} maxLength={1500} value={comment} onChange={(event) => setComment(event.target.value)} />
      <label className="flex min-h-12 items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
        <input type="checkbox" className="h-6 w-6 shrink-0 accent-primary" checked={anonymous} onChange={(event) => setAnonymous(event.target.checked)} />
        <span>
          Do not show my name
          <span className="block text-[15px] text-muted-foreground">Staff see only the clinic, the month and your words. We cannot reply to you.</span>
        </span>
      </label>
      <PortalError error={send.error} />
      <Button type="submit" className="h-12 px-6 text-[16px]" disabled={!rating || send.isPending}>
        Send feedback
      </Button>
    </form>
  );
}
