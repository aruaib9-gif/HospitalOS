import { AlertTriangle, FileSignature, ShieldAlert } from "lucide-react";

const ICON = {
  critical: AlertTriangle,
  unsigned: FileSignature,
  break_glass: ShieldAlert,
};

const TONE = {
  critical: "text-[hsl(var(--critical))] bg-[hsl(var(--critical))]/8",
  unsigned: "text-[hsl(var(--warning))] bg-[hsl(var(--warning))]/8",
  break_glass: "text-[hsl(var(--info))] bg-[hsl(var(--info))]/8",
};

export default function AttentionPanel({ items }) {
  return (
    <section className="rounded-xl border border-border bg-card">
      <header className="flex items-center justify-between border-b border-border px-5 py-3">
        <h2 className="font-heading text-[13px] font-semibold tracking-[-0.01em]">
          Needs attention
        </h2>
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
          {items.length}
        </span>
      </header>
      <ul className="divide-y divide-border">
        {items.map((item) => {
          const Icon = ICON[item.kind] || AlertTriangle;
          return (
            <li key={item.id} className="flex gap-3 px-5 py-3.5">
              <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-md ${TONE[item.kind]}`}>
                <Icon className="h-3.5 w-3.5" strokeWidth={2} />
              </span>
              <div className="min-w-0">
                <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                  {item.title}
                </p>
                <p className="mt-1 text-[12.5px] leading-snug text-foreground">{item.detail}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">{item.meta}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}