import SignedInGate from "@/components/auth/SignedInGate";
import AppShell from "@/components/shell/AppShell";

// Every page under (app) is the staff workspace and needs a signed-in user.
export default function SignedInLayout({ children }) {
  return (
    <SignedInGate>
      <AppShell>{children}</AppShell>
    </SignedInGate>
  );
}
