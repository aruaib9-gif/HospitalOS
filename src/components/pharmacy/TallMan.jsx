// Tall-man lettering for look-alike drug names: the uppercase run is emphasised
// so "amLODIPine" cannot be misread as another medicine at a glance.
export default function TallMan({ text, className }) {
  if (!text) return null;
  const parts = String(text).split(/([A-Z]{2,})/);
  return (
    <span className={className}>
      {parts.map((part, index) =>
        /^[A-Z]{2,}$/.test(part) ? (
          <strong key={index} className="font-semibold uppercase tracking-[0.06em]">
            {part}
          </strong>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </span>
  );
}