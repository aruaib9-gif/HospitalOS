"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import PageHeader from "@/components/ui-kit/PageHeader";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StaffSecurityTable from "@/components/security/StaffSecurityTable";
import RecoveryQueue from "@/components/security/RecoveryQueue";
import { useStaffSecurity } from "@/lib/hospital/queries";
import {
  approveRecovery,
  declineRecovery,
  unlockAccount,
  verifyRecovery,
} from "@/lib/hospital/security";


function StaffSecurityPage() {
  const { data, isLoading, error } = useStaffSecurity();
  const queryClient = useQueryClient();
  const unlock = useAction(unlockAccount);
  const verify = useAction(verifyRecovery);
  const approve = useAction(approveRecovery);
  const decline = useAction(declineRecovery);
  const [busyId, setBusyId] = useState("");

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["hos", "security"] });

  async function run(id, task, success) {
    setBusyId(id);
    try {
      await task();
      await refresh();
      toast.success(success);
    } catch (err) {
      toast.error(err.message || "That did not work.");
    } finally {
      setBusyId("");
    }
  }

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-[960px] px-5 py-7">
        <p className="text-[12.5px] text-muted-foreground">Loading staff security…</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto w-full max-w-[960px] px-5 py-7">
        <ErrorNote error={error} />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[960px] space-y-4 px-5 py-7">
      <PageHeader
        eyebrow="Administration"
        title="Staff security"
        description="Who has a second factor, who is locked out, and the queue of people who have lost their phone. Identity is checked by one administrator and approved by another; no password or code is ever shown here."
      />

      <RecoveryQueue
        requests={data.requests}
        busyId={busyId}
        onVerify={(id, method, note) =>
          run(id, () => verify({ data: { id, method, note } }), "Identity check recorded.")
        }
        onApprove={(id) =>
          run(
            id,
            () => approve({ data: { id } }),
            "Reset approved. Their sessions ended and they must enrol again.",
          )
        }
        onDecline={(id, reason) =>
          run(id, () => decline({ data: { id, reason } }), "Request declined.")
        }
      />

      <StaffSecurityTable
        staff={data.staff}
        busyId={busyId}
        onUnlock={(person) =>
          run(person.id, () => unlock({ data: { staffId: person.id } }), "Account unlocked.")
        }
      />
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Staff security · HospitalOS</title>
      <StaffSecurityPage />
    </>
  );
}
