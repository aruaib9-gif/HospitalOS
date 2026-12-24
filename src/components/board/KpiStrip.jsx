const CELLS = [
  { key: "waiting", label: "Waiting" },
  { key: "inConsultation", label: "In consultation" },
  { key: "resultsPending", label: "Results pending" },
  { key: "pharmacyQueue", label: "Pharmacy queue" },
];

export default function KpiStrip({ counts, footer }) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="grid grid-cols-2 gap-px bg-border lg:grid-cols-4">
        {CELLS.map((cell) => (
          <div key={cell.key} className="bg-card px-5 py-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
              {cell.label}
            </p>
            <p className="mt-2 font-heading text-[26px] font-semibold leading-none tracking-[-0.02em] tnum">
              {counts[cell.key]}
            </p>
          </div>
        ))}
      </div>
      {footer && (
        <div className="flex items-center justify-between border-t border-border px-5 py-2.5">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            {footer}
          </span>
        </div>
      )}
    </div>
  );
}