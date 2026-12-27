import PortalError from "@/components/portal/PortalError";
import PrivateLock from "@/components/portal/PrivateLock";
import RecordList from "@/components/portal/RecordList";
import ResultItem from "@/components/portal/ResultItem";
import { longDay } from "@/lib/portal/dates";
import { useResults } from "@/lib/portal/usePortal";

const WAITING = {
  discuss: ({ count, date }) => `${count === 1 ? "A result" : `${count} results`} from your visit on ${longDay(date)} will be discussed with you. Your clinic aims to do this within two weeks.`,
  correcting: ({ date }) => `A result from your visit on ${longDay(date)} is being corrected. Your clinic will explain it to you.`,
  collect: ({ count, date }) => `${count === 1 ? "A result" : `${count} results`} from your visit on ${longDay(date)} can only be collected at the hospital. Bring your ID.`,
};

export default function ResultsView({ person }) {
  const { data, error } = useResults(person.id);
  if (error) return <PortalError error={error} />;
  if (!data) return <div className="h-48 animate-pulse rounded-xl bg-muted" />;
  return (
    <>
      {data.notes.map((note) => (
        <p key={note} className="rounded-xl bg-muted px-4 py-3 text-[15px]">
          {note}
        </p>
      ))}
      {data.waiting.length > 0 && <RecordList title="On the way" items={data.waiting} render={(w) => <p>{WAITING[w.kind](w)}</p>} />}
      <RecordList title="Ready to read" empty="No results are ready." items={data.results} render={(r) => <ResultItem result={r} person={person} />} />
      <PrivateLock lock={data.locked} />
      <p className="text-[15px] text-muted-foreground">
        Questions about a result? {data.phone ? <a className="font-medium text-primary underline" href={`tel:${data.phone}`}>Call {data.phone}</a> : "Call or visit your clinic"}. If you feel very ill, go to the hospital now.
      </p>
    </>
  );
}
