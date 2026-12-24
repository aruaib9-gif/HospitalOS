const TONE = {
  emergency: "bg-[hsl(var(--critical))]",
  urgent: "bg-[hsl(var(--warning))]",
  routine: "bg-[hsl(var(--info))]",
};

export function TriageDot({ level = "routine" }) {
  return (
    <span
      className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${TONE[level] || TONE.routine}`}
      aria-label={`${level} priority`}
    />
  );
}

const STATUS = {
  waiting: { label: "Waiting", cls: "bg-[hsl(var(--warning))]/10 text-[hsl(var(--warning))]" },
  in_consultation: {
    label: "In consult",
    cls: "bg-[hsl(var(--primary))]/10 text-[hsl(var(--primary))]",
  },
  awaiting_results: {
    label: "Awaiting results",
    cls: "bg-[hsl(var(--info))]/10 text-[hsl(var(--info))]",
  },
  completed: { label: "Completed", cls: "bg-muted text-muted-foreground" },
};

export function StatusPill({ status }) {
  const s = STATUS[status] || STATUS.waiting;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-medium ${s.cls}`}
    >
      {s.label}
    </span>
  );
}