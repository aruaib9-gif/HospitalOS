import { useEffect } from "react";
import { useAction } from "@/lib/rpc";
import { endPortalSession, keepAlive } from "@/lib/portal/portalPatient";
import { IDLE_MINUTES } from "@/lib/portal/portalCore";
import { signInAgain } from "@/lib/portal/usePortal";

const EVENTS = ["pointerdown", "keydown", "scroll", "touchstart"];

// Signs out after ten quiet minutes. The server applies the same limit, so a
// closed laptop or a stopped script changes nothing.
export default function useIdleSignOut() {
  const ping = useAction(keepAlive);
  const end = useAction(endPortalSession);
  useEffect(() => {
    let used = Date.now();
    let told = Date.now();
    const touch = () => (used = Date.now());
    EVENTS.forEach((e) => window.addEventListener(e, touch, { passive: true, capture: true }));
    const timer = setInterval(() => {
      if (Date.now() - used >= IDLE_MINUTES * 60_000) {
        clearInterval(timer);
        end({ data: {} }).finally(() => signInAgain());
      } else if (used > told && Date.now() - told > 120_000) {
        told = Date.now();
        ping().catch(() => {}); // The next real request shows the problem.
      }
    }, 15_000);
    return () => {
      clearInterval(timer);
      EVENTS.forEach((e) => window.removeEventListener(e, touch, { capture: true }));
    };
  }, [ping, end]);
}
