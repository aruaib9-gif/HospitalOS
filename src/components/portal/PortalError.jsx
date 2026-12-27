import Button from "@/components/ui-kit/Button";
import { CONFIRM_FIRST, SIGN_IN_AGAIN } from "@/lib/portal/portalCore";
import { signInAgain } from "@/lib/portal/usePortal";

// A refusal in plain words. When signing in again would fix it, offers that.
export default function PortalError({ error }) {
  if (!error) return null;
  const again = [SIGN_IN_AGAIN, CONFIRM_FIRST].includes(error.message);
  return (
    <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4">
      <p className="text-[16px] text-foreground">{error.message}</p>
      {again && (
        <Button className="mt-3 h-12 px-5 text-[16px]" onClick={() => signInAgain()}>
          Sign in again
        </Button>
      )}
    </div>
  );
}
