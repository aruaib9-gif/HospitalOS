const FLAG_LABEL = {
  normal: "Normal",
  low: "L",
  high: "H",
  critical_low: "LL",
  critical_high: "HH",
};

const fmt = (iso) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", {
        timeZone: "Africa/Lagos",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

export default function LabReport({ order, patient, results, lab }) {
  const current = (results || []).find((r) => r.is_current) || null;
  const history = (results || []).filter((r) => !r.is_current);

  return (
    <article className="print-sheet mx-auto w-full max-w-[820px] rounded-xl border border-border bg-card p-7 shadow-sm sm:p-9">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-primary pb-4">
        <div>
          <h2 className="font-heading text-[19px] font-semibold tracking-[-0.02em] text-foreground">
            {lab?.name || "Laboratory"}
          </h2>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
            {[lab?.address, lab?.state, lab?.phone].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="text-right">
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            Laboratory report
          </p>
          <p className="font-mono text-[12px] text-foreground tnum">{order.order_number}</p>
        </div>
      </header>

      <section className="mt-5 grid gap-x-6 gap-y-1.5 text-[11.5px] sm:grid-cols-2">
        <p>
          <span className="text-muted-foreground">Patient </span>
          <span className="font-medium text-foreground">{patient?.patient_name}</span>
        </p>
        <p>
          <span className="text-muted-foreground">MRN </span>
          <span className="font-mono text-foreground tnum">{patient?.mrn || "—"}</span>
        </p>
        <p>
          <span className="text-muted-foreground">Sex / age </span>
          <span className="text-foreground">
            {patient?.sex || "—"} · {patient?.age ?? "—"} yrs
          </span>
        </p>
        <p>
          <span className="text-muted-foreground">Date of birth </span>
          <span className="text-foreground">{patient?.birth_date || "—"}</span>
        </p>
        <p>
          <span className="text-muted-foreground">Specimen </span>
          <span className="text-foreground">
            {order.specimen || "—"} · {order.container || "—"}
          </span>
        </p>
        <p>
          <span className="text-muted-foreground">Barcode </span>
          <span className="font-mono text-foreground tnum">{order.barcode || "—"}</span>
        </p>
        <p>
          <span className="text-muted-foreground">Collected </span>
          <span className="text-foreground">{fmt(order.collected_at)}</span>
        </p>
        <p>
          <span className="text-muted-foreground">Received </span>
          <span className="text-foreground">{fmt(order.received_at)}</span>
        </p>
        <p>
          <span className="text-muted-foreground">Ordered by </span>
          <span className="text-foreground">{order.ordered_by_name || "—"}</span>
        </p>
        <p>
          <span className="text-muted-foreground">Priority </span>
          <span className="text-foreground">{order.priority}</span>
        </p>
        {order.clinical_info && (
          <p className="sm:col-span-2">
            <span className="text-muted-foreground">Clinical information </span>
            <span className="text-foreground">{order.clinical_info}</span>
          </p>
        )}
      </section>

      <table className="mt-6 w-full border-collapse text-[11.5px]">
        <thead>
          <tr className="border-y border-border text-left">
            <th className="py-2 pr-3 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              Investigation
            </th>
            <th className="py-2 pr-3 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              Result
            </th>
            <th className="py-2 pr-3 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              Unit
            </th>
            <th className="py-2 pr-3 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              Reference
            </th>
            <th className="py-2 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              Flag
            </th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-border align-top">
            <td className="py-2.5 pr-3">
              <span className="text-foreground">{order.test_name}</span>
              <span className="ml-1.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                {order.test_code}
              </span>
            </td>
            <td className="py-2.5 pr-3 font-medium text-foreground tnum">
              {current?.value_text || order.result_value || "—"}
              {current?.status === "corrected" && (
                <span className="ml-1.5 font-mono text-[9.5px] uppercase text-[hsl(var(--info))]">
                  corrected
                </span>
              )}
              {order.entered_in_error && (
                <span className="ml-1.5 font-mono text-[9.5px] uppercase text-[hsl(var(--critical))]">
                  entered in error
                </span>
              )}
            </td>
            <td className="py-2.5 pr-3 text-muted-foreground">{current?.unit || order.result_unit || "—"}</td>
            <td className="py-2.5 pr-3 text-muted-foreground">
              {current?.reference_label || order.reference_range || "—"}
            </td>
            <td className="py-2.5 text-foreground">
              {FLAG_LABEL[current?.flag || order.result_flag] || "—"}
            </td>
          </tr>
        </tbody>
      </table>

      {(current?.comment || order.result_comment) && (
        <p className="mt-3 text-[11.5px] leading-relaxed text-foreground">
          <span className="text-muted-foreground">Comment: </span>
          {current?.comment || order.result_comment}
        </p>
      )}

      {history.length > 0 && (
        <section className="mt-5">
          <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
            Version history (superseded)
          </p>
          <ul className="mt-1.5 space-y-1">
            {history.map((version) => (
              <li key={version.id} className="text-[11px] text-muted-foreground">
                v{version.version}: {version.value_text} {version.unit} ·{" "}
                {FLAG_LABEL[version.flag] || version.flag} · {fmt(version.entered_at)} ·{" "}
                {version.corrected_reason || version.status}
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="mt-7 grid gap-1.5 border-t border-border pt-4 text-[11px]">
        <p>
          <span className="text-muted-foreground">Validated by </span>
          <span className="text-foreground">
            {order.validated_by_name || "—"}
            {order.validated_at ? ` · ${fmt(order.validated_at)}` : ""}
          </span>
        </p>
        <p>
          <span className="text-muted-foreground">Released by </span>
          <span className="text-foreground">
            {order.released_by_name || "—"}
            {order.released_at ? ` · ${fmt(order.released_at)}` : ""}
          </span>
        </p>
        <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">
          Results are reported in accordance with the facility's quality manual. This report is not
          valid without the name of the releasing scientist. Values outside the reference range are
          flagged; a critical value is telephoned and acknowledged separately.
        </p>
      </footer>
    </article>
  );
}