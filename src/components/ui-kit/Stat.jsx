import { cn } from "@/lib/utils";

export default function Stat({ label, value, hint, tone = "default", className }) {
  return (
    <div className={cn("rounded-xl border border-border bg-card px-4 py-3.5", className)}>
      <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
        {label}
      </p>
      <p
        className={cn(
          "mt-1 font-heading text-[20px] font-semibold tracking-[-0.02em] tnum",
          tone === "danger" && "text-[hsl(var(--critical))]",
          tone === "warning" && "text-[hsl(var(--warning))]",
          tone === "success" && "text-[hsl(var(--success))]",
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">{hint}</p>}
    </div>
  );
}