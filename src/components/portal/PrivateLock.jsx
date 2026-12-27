import ConfirmIdentity from "@/components/portal/ConfirmIdentity";

export default function PrivateLock({ lock }) {
  if (lock === "confirm") return <ConfirmIdentity>Some items are private.</ConfirmIdentity>;
  if (lock === "wait") return <p className="text-[15px] text-muted-foreground">Private items are hidden for a short time because your sign-in changed. Call the hospital if you need them now.</p>;
  return null;
}
