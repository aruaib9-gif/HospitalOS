import PortalError from "@/components/portal/PortalError";
import Button from "@/components/ui-kit/Button";
import { getOwnAccount } from "@/lib/portal/portalPay";
import { usePortalAction } from "@/lib/portal/usePortal";

export default function OwnAccount({ person, account }) {
  const ask = usePortalAction(getOwnAccount);
  if (!account.may_have_account) return null;
  const own = account.own_account;
  return (
    <section>
      <h2 className="text-[18px] font-semibold">Pay by bank transfer any time</h2>
      <div className="mt-2 space-y-2 rounded-xl border border-border bg-card px-4 py-4">
        {own ? (
          <>
            <p className="tnum text-[24px] font-semibold">{own.number}</p>
            <p>
              {own.bank}, {own.name}
            </p>
            <p className="text-[15px] text-muted-foreground">Money sent here pays {person.name}&apos;s oldest bill first. Anything left is held as a deposit.</p>
          </>
        ) : (
          <>
            <p>Get an account number that is only for {person.name}. To make it, we give Paystack the patient&apos;s name and phone number.</p>
            <Button variant="outline" className="h-12 px-5 text-[16px]" disabled={ask.isPending} onClick={() => ask.mutate({ patientId: person.id })}>
              {ask.isPending ? "Getting the number" : "Agree and get an account number"}
            </Button>
          </>
        )}
        <PortalError error={ask.error} />
      </div>
    </section>
  );
}
