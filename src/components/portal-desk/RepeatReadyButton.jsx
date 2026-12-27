import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import { markRepeatReady } from "@/lib/portal/repeatDesk";
import { usePortalAction } from "@/lib/portal/usePortal";

export default function RepeatReadyButton({ orderId }) {
  const ready = usePortalAction(markRepeatReady);
  if (ready.isSuccess) return <StatusPill tone="success">Patient told</StatusPill>;
  return (
    <>
      <Button size="sm" variant="outline" disabled={ready.isPending} onClick={() => ready.mutate({ orderId })}>
        Ready to collect
      </Button>
      <ErrorNote error={ready.error} />
    </>
  );
}
