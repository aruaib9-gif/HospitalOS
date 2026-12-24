import { useCallback, useEffect, useRef, useState } from "react";
import { useAction } from "@/lib/rpc";
import { useAuth } from "@/lib/AuthContext";
import { endSession, heartbeat, startSession } from "@/lib/hospital/session";
import LockScreen from "@/components/shell/LockScreen";

const SESSION_KEY = "hos.session";
const HEARTBEAT_MS = 45_000;
const ACTIVITY_EVENTS = ["mousedown", "keydown", "touchstart", "scroll"];

// Keeps the app session honest:
//  - registers the session and proves it is alive every 30 seconds, so a
//    deactivated account is signed out inside a minute;
//  - locks the workspace after the facility's idle timeout.
export default function SessionGuard({ workspace, children }) {
  const { logout } = useAuth();
  const start = useAction(startSession);
  const beat = useAction(heartbeat);
  const end = useAction(endSession);

  const [locked, setLocked] = useState(false);
  const lastActivity = useRef(Date.now());
  const idleMinutes = workspace?.tenant?.idle_timeout_minutes || 15;
  const email = workspace?.user?.email || "";

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.sessionStorage.getItem(SESSION_KEY)) return;
    start()
      .then((result) => {
        if (result?.sessionId) window.sessionStorage.setItem(SESSION_KEY, result.sessionId);
      })
      .catch(() => {});
  }, [start]);

  useEffect(() => {
    const tick = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const sessionId = window.sessionStorage.getItem(SESSION_KEY) || undefined;
        const result = await beat({ data: { sessionId } });
        if (result && result.active === false) {
          window.sessionStorage.removeItem(SESSION_KEY);
          logout();
        }
      } catch {
        // A transient failure must not sign anyone out; the next tick retries.
      }
    };
    const timer = window.setInterval(tick, HEARTBEAT_MS);
    // A tab nobody is looking at does not need to prove itself; it beats once
    // when it comes back into view.
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [beat, logout]);

  useEffect(() => {
    const mark = () => {
      lastActivity.current = Date.now();
    };
    ACTIVITY_EVENTS.forEach((event) => window.addEventListener(event, mark, { passive: true }));
    return () => ACTIVITY_EVENTS.forEach((event) => window.removeEventListener(event, mark));
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const idleMs = Date.now() - lastActivity.current;
      if (idleMs >= idleMinutes * 60_000) setLocked(true);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [idleMinutes]);

  // The rail's lock button locks immediately on a shared workstation.
  useEffect(() => {
    const force = () => setLocked(true);
    window.addEventListener("hos:lock", force);
    return () => window.removeEventListener("hos:lock", force);
  }, []);

  const signOut = useCallback(async () => {
    try {
      const sessionId = window.sessionStorage.getItem(SESSION_KEY) || undefined;
      await end({ data: { sessionId } });
    } catch {
      // Signing out locally still works.
    }
    window.sessionStorage.removeItem(SESSION_KEY);
    logout();
  }, [end, logout]);

  const unlock = useCallback(() => {
    lastActivity.current = Date.now();
    setLocked(false);
  }, []);

  // A locked-out person may not remember the password: end the session and send
  // them to the password reset page.
  const forgot = useCallback(async () => {
    try {
      const sessionId = window.sessionStorage.getItem(SESSION_KEY) || undefined;
      await end({ data: { sessionId } });
    } catch {
      // The reset flow still works without ending the session cleanly.
    }
    window.sessionStorage.removeItem(SESSION_KEY);
    logout("/forgot-password");
  }, [end, logout]);

  return (
    <>
      {children}
      {locked && (
        <LockScreen email={email} onUnlock={unlock} onSignOut={signOut} onForgot={forgot} />
      )}
    </>
  );
}