import Button from "@/components/ui-kit/Button";
import { FRESH_MINUTES } from "@/lib/portal/portalCore";
import { signInAgain } from "@/lib/portal/usePortal";

// Shown in place of an action that needs a sign-in from the last few minutes.
export default function ConfirmIdentity({ children }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="text-[16px] font-medium">Confirm it is you</p>
      <p className="mt-1 text-[15px] text-muted-foreground">
        {children} Sign in again, then you have {FRESH_MINUTES} minutes.
      </p>
      <Button variant="outline" className="mt-3 h-12 px-5 text-[16px]" onClick={() => signInAgain()}>
        Sign in again
      </Button>
    </div>
  );
}
