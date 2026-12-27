import StatusPill from "@/components/ui-kit/StatusPill";

export default function LiveBadge({ live }) {
  return <StatusPill tone={live ? "success" : "neutral"}>{live ? "Live" : "Reconnecting"}</StatusPill>;
}
