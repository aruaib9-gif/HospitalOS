export default function ErrorNote({ error }) {
  if (!error) return null;
  const message = error.message || "Something went wrong.";
  return (
    <div className="rounded-lg border border-[hsl(var(--critical))]/25 bg-[hsl(var(--critical))]/[0.06] px-3.5 py-2.5">
      <p className="text-[12px] leading-relaxed text-[hsl(var(--critical))]">{message}</p>
    </div>
  );
}