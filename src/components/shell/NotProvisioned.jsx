import Link from "next/link";
import { LogOut, ShieldQuestion } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import BrandMark from "@/components/shell/BrandMark";
import Button from "@/components/ui-kit/Button";

export default function NotProvisioned({ workspace }) {
  const { logout } = useAuth();
  return (
    <div className="mx-auto flex min-h-[70vh] w-full max-w-[520px] flex-col justify-center px-5">
      <BrandMark className="mb-8 [&_span]:text-foreground" />
      <ShieldQuestion className="h-6 w-6 text-muted-foreground" strokeWidth={1.5} />
      <h1 className="mt-4 font-heading text-[24px] font-semibold tracking-[-0.02em]">
        Your account is not attached to a facility
      </h1>
      <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">
        HospitalOS denies access by default. A facility administrator must assign your clinical
        role before any patient record opens. Signed in as{" "}
        <span className="text-foreground">{workspace?.user?.email}</span>.
      </p>
      <p className="mt-3 text-[13px]">
        Are you a patient?{" "}
        <Link href="/portal" className="font-medium text-primary underline">
          Open the patient portal
        </Link>
      </p>
      <div className="mt-6 flex gap-2">
        <Button variant="outline" onClick={() => logout()}>
          <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
          Sign out
        </Button>
        <Button variant="ghost" onClick={() => window.location.reload()}>
          Check again
        </Button>
      </div>
    </div>
  );
}