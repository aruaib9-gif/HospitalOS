export default function Empty({ title, hint, icon: Icon }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
      {Icon && <Icon className="mb-2.5 h-5 w-5 text-border" strokeWidth={1.5} />}
      <p className="text-[13px] font-medium text-foreground">{title}</p>
      {hint && <p className="mt-1 max-w-[34ch] text-[12px] leading-relaxed text-muted-foreground">{hint}</p>}
    </div>
  );
}