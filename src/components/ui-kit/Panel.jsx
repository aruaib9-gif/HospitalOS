import { cn } from "@/lib/utils";

export default function Panel({ title, meta, action, children, className, bodyClassName }) {
  return (
    <section className={cn("overflow-hidden rounded-xl border border-border bg-card", className)}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
          <div className="flex items-baseline gap-2.5">
            {title && (
              <h2 className="font-heading text-[13px] font-semibold tracking-[-0.01em]">{title}</h2>
            )}
            {meta && (
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                {meta}
              </span>
            )}
          </div>
          {action}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}