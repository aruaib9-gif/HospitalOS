export default function PageHeader({ eyebrow, title, description, actions, children }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && (
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            {eyebrow}
          </p>
        )}
        <h1 className="mt-2 font-heading text-[24px] font-semibold leading-none tracking-[-0.025em] sm:text-[30px]">
          {title}
        </h1>
        {description && (
          <p className="mt-2 max-w-[62ch] text-[12.5px] leading-relaxed text-muted-foreground">
            {description}
          </p>
        )}
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}