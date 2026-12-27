import { Paperclip, X } from "lucide-react";

export default function FilePick({ files, max, onChange }) {
  return (
    <div className="space-y-2">
      {files.map((file, index) => (
        <p key={`${file.name}-${index}`} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card pl-4 text-[15px]">
          <span className="min-w-0 break-all py-2">{file.name}</span>
          <button type="button" aria-label={`Remove ${file.name}`} className="flex h-12 w-12 shrink-0 items-center justify-center" onClick={() => onChange(files.filter((_, i) => i !== index))}>
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </p>
      ))}
      {files.length < max && (
        <label className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-4 text-[16px] font-medium focus-within:ring-2 focus-within:ring-ring">
          <Paperclip className="h-4 w-4" aria-hidden="true" />
          Add a photo or PDF
          <input
            type="file"
            accept=".pdf,.jpg,.jpeg,.png"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onChange([...files, file]);
              event.target.value = "";
            }}
          />
        </label>
      )}
      <p className="text-[14px] text-muted-foreground">Up to {max === 1 ? "one file" : `${max} files`}, 10 MB each.</p>
    </div>
  );
}
