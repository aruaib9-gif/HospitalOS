import ErrorNote from "@/components/ui-kit/ErrorNote";
import Panel from "@/components/ui-kit/Panel";
import { RATINGS } from "@/lib/portal/serviceCore";
import { useVisitFeedback } from "@/lib/portal/useService";

const monthName = (month) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", month: "long", year: "numeric" });

export default function FeedbackReport() {
  const { data, error } = useVisitFeedback();
  if (error) return <ErrorNote error={error} />;
  if (!data) return <div className="h-48 animate-pulse rounded-xl bg-muted" />;
  if (!data.asked) return <p className="rounded-xl bg-muted px-4 py-3 text-[13px]">No feedback yet. Patients with a portal account are asked after each visit that ends in the queue.</p>;
  return (
    <div className="space-y-5">
      <p className="text-[13px]">
        {data.answered} of {data.asked} patients answered.
      </p>
      {data.clinics.length > 0 && (
        <Panel title="By clinic">
          <ul className="divide-y divide-border">
            {data.clinics.map((c) => (
              <li key={c.clinic} className="flex items-baseline justify-between gap-4 px-5 py-3 text-[13px]">
                <span className="font-medium">{c.clinic}</span>
                <span className="tnum">
                  {c.average.toFixed(1)} out of 5 <span className="text-muted-foreground">from {c.count}</span>
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Panel title="Latest comments">
        {data.comments.length === 0 && <p className="px-5 py-4 text-[13px] text-muted-foreground">No comments yet.</p>}
        <ul className="divide-y divide-border">
          {data.comments.map((c, index) => (
            <li key={index} className="px-5 py-3.5 text-[13px]">
              <p className="whitespace-pre-wrap break-words">{c.text}</p>
              <p className="mt-1 text-[12px] text-muted-foreground">
                {RATINGS[c.rating]}. {c.clinic}, {monthName(c.month)}. {c.by || "Anonymous"}
              </p>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
