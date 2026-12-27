import { useEffect, useRef, useState } from "react";
import { chime } from "@/lib/chime";

const LATE_MS = 45_000;

// A patient's own visit, checked every few seconds by the page. Rings when they are called.
// `paused` means the checks have stopped working, so what is on the screen may be old; `at` says
// from when it is.
export default function useLiveView({ view, fetchedAt }) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, []);

  const called = !!view?.called;
  const wasCalled = useRef(false);
  useEffect(() => {
    if (called && !wasCalled.current) {
      chime();
      navigator.vibrate?.([300, 150, 300]);
    }
    wasCalled.current = called;
  }, [called]);

  return { view, at: fetchedAt, paused: now - fetchedAt > LATE_MS };
}
