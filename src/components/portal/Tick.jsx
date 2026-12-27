// A tick box with a full-width tap target.
export default function Tick({ label, hint, ...props }) {
  return (
    <label className="flex min-h-12 items-center gap-3 px-4 py-2">
      <input type="checkbox" className="h-6 w-6 shrink-0 accent-primary" {...props} />
      <span>
        <span className="block text-[16px]">{label}</span>
        {hint && <span className="block text-[14px] text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );
}
