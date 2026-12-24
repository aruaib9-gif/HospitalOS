import { cn } from "@/lib/utils";

export default function BrandMark({ className, compact = false }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <span className="relative grid h-8 w-8 place-items-center rounded-[9px] bg-[hsl(168_58%_45%)] text-[hsl(172_40%_10%)]">
        <span className="absolute inset-x-[7px] top-[9px] h-[3px] rounded-full bg-current opacity-90" />
        <span className="absolute inset-y-[7px] left-1/2 w-[3px] -translate-x-1/2 rounded-full bg-current opacity-90" />
      </span>
      {!compact && (
        <span className="flex flex-col leading-none">
          <span className="font-heading text-[15px] font-semibold tracking-[-0.01em] text-white">
            HospitalOS
          </span>
          <span className="mt-1 font-mono text-[9px] uppercase tracking-[0.22em] text-white/45">
            Clinical system
          </span>
        </span>
      )}
    </div>
  );
}