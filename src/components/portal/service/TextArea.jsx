export default function TextArea({ label, ...props }) {
  return (
    <label className="block text-[15px]">
      {label}
      <textarea rows={5} className="mt-1 block w-full rounded-lg border border-input bg-card px-3 py-2 text-[16px] text-foreground" {...props} />
    </label>
  );
}
