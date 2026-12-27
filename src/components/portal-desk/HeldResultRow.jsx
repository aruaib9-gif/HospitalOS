import Link from "next/link";
import ReleaseForm from "@/components/portal-desk/ReleaseForm";
import StatusPill from "@/components/ui-kit/StatusPill";
import { FLAG_LABEL, FLAG_TONE } from "@/lib/hospital/labReference";
import { toHref } from "@/lib/href";

const RESULT_PAGE = { lab: "/lab/$orderId", imaging: "/imaging/studies/$orderId" };

export default function HeldResultRow({ item }) {
  const { value, range, flag, comment, impression } = item.detail;
  return (
    <li className="space-y-3 px-5 py-4 text-[13px]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[14px] font-medium">{item.name}</p>
          <p className="text-muted-foreground">
            {item.patient}, {item.mrn}. Asked for by {item.clinician}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {item.correcting && <StatusPill tone="info">Corrected after the patient saw it</StatusPill>}
          <StatusPill tone={item.escalated ? "danger" : item.reminded ? "warning" : "neutral"}>{item.days === 0 ? "Since today" : `Waiting ${item.days} day${item.days === 1 ? "" : "s"}`}</StatusPill>
          <Link href={toHref(RESULT_PAGE[item.source], { orderId: item.order_id })} className="font-medium text-primary underline">
            Open result
          </Link>
        </div>
      </div>
      {value && (
        <p>
          <span className="text-[15px] font-semibold tnum">{value}</span> <StatusPill tone={FLAG_TONE[flag]}>{FLAG_LABEL[flag] || "No flag"}</StatusPill>
          {range && <span className="ml-2 text-muted-foreground">Range {range}</span>}
        </p>
      )}
      {comment && <p>{comment}</p>}
      {impression && <p className="whitespace-pre-wrap">{impression}</p>}
      <p className="text-muted-foreground">Held because: {item.reasons.join(", ").toLowerCase()}</p>
      <ReleaseForm item={item} />
    </li>
  );
}
