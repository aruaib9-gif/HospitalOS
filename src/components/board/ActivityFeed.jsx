export default function ActivityFeed({ items }) {
  return (
    <section className="rounded-xl border border-border bg-card">
      <header className="flex items-center justify-between border-b border-border px-5 py-3">
        <h2 className="font-heading text-[13px] font-semibold tracking-[-0.01em]">
          Recent activity
        </h2>
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
          Audited
        </span>
      </header>
      <ul className="divide-y divide-border">
        {items.map((item) => (
          <li key={item.id} className="flex items-baseline gap-3 px-5 py-3">
            <span className="font-mono text-[10px] text-muted-foreground tnum">{item.time}</span>
            <p className="min-w-0 flex-1 text-[12px] leading-relaxed text-muted-foreground">
              <span className="text-foreground">{item.actor}</span> {item.action}{" "}
              <span className="text-foreground">{item.subject}</span>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}