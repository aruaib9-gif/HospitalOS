import { useEffect, useState } from "react";
import { AlertTriangle, X } from "lucide-react";

const KEY = "hos_open_patients";
const WINDOW_MS = 3 * 60_000;

function tabId() {
  const existing = sessionStorage.getItem("hos_tab_id");
  if (existing) return existing;
  const created = Math.random().toString(36).slice(2);
  sessionStorage.setItem("hos_tab_id", created);
  return created;
}

// Two patients in two tabs is how the wrong note ends up in the wrong record.
// Each tab records who it has open; a tab that sees a different, recently
// opened patient says so plainly.
export default function TabWarning({ patientId, patientName }) {
  const [other, setOther] = useState(null);

  useEffect(() => {
    if (typeof window === "undefined" || !patientId) return;
    const me = tabId();

    const read = () => {
      let map = {};
      try {
        map = JSON.parse(localStorage.getItem(KEY) || "{}");
      } catch {
        map = {};
      }
      const now = Date.now();
      const fresh = Object.entries(map).filter(([, v]) => now - (v.at || 0) < WINDOW_MS);
      const conflicting = fresh.find(([id, v]) => id !== me && v.patientId !== patientId);
      setOther(conflicting ? conflicting[1] : null);

      const next = Object.fromEntries(fresh);
      next[me] = { patientId, name: patientName, at: now };
      localStorage.setItem(KEY, JSON.stringify(next));
    };

    read();
    const timer = setInterval(read, 15_000);
    const onLeave = () => {
      try {
        const map = JSON.parse(localStorage.getItem(KEY) || "{}");
        delete map[me];
        localStorage.setItem(KEY, JSON.stringify(map));
      } catch {
        /* storage unavailable */
      }
    };
    window.addEventListener("beforeunload", onLeave);
    return () => {
      clearInterval(timer);
      window.removeEventListener("beforeunload", onLeave);
      onLeave();
    };
  }, [patientId, patientName]);

  if (!other) return null;

  return (
    <div className="mb-3 flex items-start gap-2 rounded-lg border border-[hsl(var(--warning))]/35 bg-[hsl(var(--warning))]/[0.08] px-3.5 py-2.5">
      <AlertTriangle
        className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(var(--warning))]"
        strokeWidth={2}
      />
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-medium text-[hsl(var(--warning))]">
          Another patient is open in a different tab
        </p>
        <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
          {other.name || "A patient"} was opened there minutes ago. Working on two patients at once
          is how a note lands in the wrong record — close the other tab, or confirm you are on{" "}
          {patientName}.
        </p>
      </div>
      <button
        type="button"
        onClick={() => setOther(null)}
        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        aria-label="Dismiss"
      >
        <X className="h-3.5 w-3.5" strokeWidth={2} />
      </button>
    </div>
  );
}