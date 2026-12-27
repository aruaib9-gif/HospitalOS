import { formatDateTime } from "@/lib/hospital/format";

// What has happened so far, newest last.
export default function Steps({ history }) {
  return (
    <ol className="mt-3 space-y-3 border-l-2 border-border pl-4">
      {history.map((step, index) => (
        <li key={index}>
          <p className="whitespace-pre-wrap text-[15px]">{step.text}</p>
          <p className="text-[14px] text-muted-foreground">{formatDateTime(step.at)}</p>
        </li>
      ))}
    </ol>
  );
}
