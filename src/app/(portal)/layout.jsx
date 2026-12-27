import { Suspense } from "react";
import SignedInGate from "@/components/auth/SignedInGate";
import PortalShell from "@/components/portal/PortalShell";

// The patient portal. Whose record is open travels in the address (?person=), so it survives
// every tab; Suspense is there because the pages read it.
export const metadata = {
  title: "Patient portal",
  robots: { index: false },
  manifest: "/api/public-routes/portal-manifest",
};

export default function PortalLayout({ children }) {
  return (
    <SignedInGate>
      <Suspense fallback={null}>
        <PortalShell>{children}</PortalShell>
      </Suspense>
    </SignedInGate>
  );
}
