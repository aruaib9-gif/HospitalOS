import { cn } from "@/lib/utils";

const TONE = {
  completed: "border-transparent bg-[hsl(var(--success))]/10 text-[hsl(var(--success))]",
  skipped: "border-transparent bg-muted text-muted-foreground line-through",
  called: "border-transparent bg-primary text-primary-foreground",
  in_service: "border-transparent bg-primary text-primary-foreground",
  ready: "border-[hsl(var(--warning))]/40 bg-[hsl(var(--warning))]/10 text-foreground",
  blocked: "border-[hsl(var(--critical))]/40 bg-card text-[hsl(var(--critical))]",
  planned: "border-dashed border-border bg-card text-muted-foreground",
};

function detail(step) {
  if (step.state === "called") return `called, ${step.room || "desk"}`;
  if (step.state === "in_service") return `now, ${step.room || "in room"}`;
  if (step.state === "ready") return `${step.position ? `no. ${step.position}, ` : ""}${step.waited} min`;
  if (step.state === "blocked") return step.reason;
  return "";
}

export default function StepChip({ step, onOpen, onDragStart, onDragEnd }) {
  const open = !["completed", "skipped", "in_service"].includes(step.state);
  const text = detail(step);
  return (
    <button
      type="button"
      disabled={!open}
      draggable={open && step.rooms.length > 0}
      onDragStart={(event) => {
        event.dataTransfer.setData("text/plain", step.label);
        // Showing the rooms at once would shift the page and end the drag.
        setTimeout(() => onDragStart(step), 0);
      }}
      onDragEnd={onDragEnd}
      onClick={() => onOpen(step)}
      className={cn("rounded-lg border px-2.5 py-1 text-left text-[12px] leading-snug disabled:cursor-default", TONE[step.state], step.over_target && "ring-2 ring-[hsl(var(--critical))]/50")}
    >
      <span className="font-medium">{step.label}</span>
      {text && <span className="block text-[11px] opacity-85 tnum">{text}</span>}
    </button>
  );
}
