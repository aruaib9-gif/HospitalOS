import { formatMoney } from "@/lib/hospital/format";
import { longDay } from "@/lib/portal/dates";

const STATE = { pending: (by) => `Awaiting approval from ${by}`, approved: (by) => `Approved by ${by}`, declined: (by) => `Not approved by ${by}. Ask the hospital what to do next` };

export default function CoverCard({ cover, approvals }) {
  if (!cover && !approvals.length) return null;
  return (
    <section>
      <h2 className="text-[18px] font-semibold">HMO or employer cover</h2>
      <div className="mt-2 space-y-3 rounded-xl border border-border bg-card px-4 py-4">
        {cover && (
          <div>
            <p className="text-[17px] font-medium">{[cover.payer, cover.plan].filter(Boolean).join(", ")}</p>
            {cover.member && <p className="text-[15px]">Member number {cover.member}</p>}
            {(cover.from || cover.to) && (
              <p className="text-[15px]">
                {cover.ended ? "Ended" : "Active"}
                {cover.from && !cover.ended && ` from ${longDay(cover.from)}`}
                {cover.to && (cover.ended ? ` on ${longDay(cover.to)}` : ` until ${longDay(cover.to)}`)}
              </p>
            )}
            <p className="text-[15px] text-muted-foreground">{cover.remaining_kobo === null ? "To know how much cover is left, ask your HMO or employer." : `${formatMoney(cover.remaining_kobo)} left, as of ${longDay(cover.remaining_on)}`}</p>
          </div>
        )}
        {approvals.map((a) => (
          <div key={a.id} className="border-t border-border pt-3 first:border-0 first:pt-0">
            <p className="font-medium">{a.name}</p>
            <p className="text-[15px]">{STATE[a.state](a.by)}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
