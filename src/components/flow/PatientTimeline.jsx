import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

const DOT = {
  done: "border-primary bg-primary text-primary-foreground",
  now: "border-primary bg-card ring-4 ring-primary/20",
  queue: "border-primary bg-card",
  waiting: "border-[hsl(var(--warning))] bg-card",
  later: "border-border bg-card",
  skipped: "border-border bg-muted",
};

function line(step) {
  if (step.state === "now") return [step.room, step.floor, step.directions].filter(Boolean).join(", ") || "You are being attended to";
  if (step.state === "queue") return [step.position ? `Number ${step.position} in line` : "In line", step.wait && `wait ${step.wait}`].filter(Boolean).join(", ");
  return { done: step.done_at ? `Done at ${step.done_at}` : "Done", waiting: step.note, later: "Later", skipped: "Not needed" }[step.state];
}

export default function PatientTimeline({ steps }) {
  return (
    <ol>
      {steps.map((step, index) => (
        <li key={step.key} className="relative flex gap-4 pb-6 last:pb-0">
          {index < steps.length - 1 && <span className="absolute bottom-0 left-[11px] top-6 w-0.5 bg-border" />}
          <span className={cn("z-[1] grid h-6 w-6 shrink-0 place-items-center rounded-full border-2", DOT[step.state])}>{step.state === "done" && <Check className="h-3.5 w-3.5" strokeWidth={3} />}</span>
          <div className="min-w-0 pt-0.5">
            <p className={cn("text-[17px] leading-snug", step.state === "now" ? "font-semibold" : step.state === "later" && "text-muted-foreground")}>{step.label}</p>
            <p className="mt-0.5 text-[15px] text-muted-foreground">{line(step)}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
