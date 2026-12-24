import { Loader2 } from "lucide-react";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import { formatDateTime, formatTime } from "@/lib/hospital/format";

function deviceLabel(ua = "") {
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Chrome\//.test(ua)
      ? "Chrome"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Browser";
  const os = /Android/.test(ua)
    ? "Android"
    : /iPhone|iPad/.test(ua)
      ? "iOS"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X/.test(ua)
          ? "Mac"
          : /Linux/.test(ua)
            ? "Linux"
            : "unknown device";
  return `${browser} on ${os}`;
}

export default function SessionRow({ session, isCurrent, onRevoke, busy }) {
  const active = session.status === "active";
  return (
    <div className="flex flex-wrap items-center gap-3 px-5 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-[12.5px] font-medium">{deviceLabel(session.user_agent)}</p>
          {isCurrent && <StatusPill tone="primary">this device</StatusPill>}
          {!active && <StatusPill tone="neutral">{session.status}</StatusPill>}
        </div>
        <p className="mt-0.5 font-mono text-[10.5px] text-muted-foreground">
          {session.ip_address || "unknown address"} · started {formatTime(session.started_at)} · last seen{" "}
          {session.last_seen_at ? formatDateTime(session.last_seen_at) : "—"}
        </p>
      </div>
      {active && onRevoke && (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onRevoke(session.id)}>
          {busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
          Sign out
        </Button>
      )}
    </div>
  );
}