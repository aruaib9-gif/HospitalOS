import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import BirthDate from "@/components/portal/BirthDate";
import PortalError from "@/components/portal/PortalError";
import Button from "@/components/ui-kit/Button";
import { redeemCode } from "@/lib/portal/portalActivate";
import { usePortalAction } from "@/lib/portal/usePortal";
import { withSearch } from "@/lib/href";

export const CODE_KEY = "portal.code";

export default function ActivateForm({ t }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [birthDate, setBirthDate] = useState("");
  useEffect(() => setCode(window.sessionStorage.getItem(CODE_KEY) || ""), []);
  const redeem = usePortalAction(redeemCode, ({ patientId }) => {
    window.sessionStorage.removeItem(CODE_KEY);
    router.push(withSearch("/portal", { person: patientId }));
  });

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        redeem.mutate({ code, birthDate });
      }}
    >
      <label className="block text-[16px] font-medium">
        {t.code}
        <input
          required
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={20}
          placeholder="ABCDE-FGHJK"
          className="mt-2 block h-14 w-full rounded-lg border border-input bg-card px-4 font-mono text-[20px] tracking-wide placeholder:text-muted-foreground/50"
        />
      </label>
      <BirthDate legend={t.dob} labels={t} onChange={setBirthDate} />
      <PortalError error={redeem.error} />
      <Button type="submit" disabled={!birthDate || redeem.isPending} className="h-14 w-full text-[17px]">
        {redeem.isPending ? "Checking..." : t.submit}
      </Button>
    </form>
  );
}
