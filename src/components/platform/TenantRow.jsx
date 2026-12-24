import { useState } from "react";
import { useAction } from "@/lib/rpc";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import { approveTenant, setTenantStatus } from "@/lib/hospital/platform";
import AssignPlanDialog from "@/components/platform/AssignPlanDialog";
import FacilitySetupDialog from "@/components/platform/FacilitySetupDialog";

const TONE = { pending: "warning", active: "success", suspended: "danger", closed: "neutral" };

export default function TenantRow({ tenant }) {
  const queryClient = useQueryClient();
  const approve = useAction(approveTenant);
  const setStatus = useAction(setTenantStatus);
  const [busy, setBusy] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  // A facility whose stored status is not one of the four known values still has to be
  // manageable: only pending and closed are genuinely inert.
  const live = tenant.status !== "pending" && tenant.status !== "closed";

  async function run(fn, payload, message) {
    setBusy(true);
    try {
      await fn({ data: payload });
      await queryClient.invalidateQueries({ queryKey: ["hos", "platform"] });
      toast.success(message);
    } catch (error) {
      toast.error(error.message || "That did not work.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3.5 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-[13.5px] font-medium text-foreground">{tenant.name}</p>
          <StatusPill tone={TONE[tenant.status] || "neutral"}>{tenant.status}</StatusPill>
        </div>
        <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">
          {(tenant.facility_type || "").replace(/_/g, " ")}
          {tenant.state ? ` · ${tenant.state}` : ""} · {tenant.branch_count} branch
          {tenant.branch_count === 1 ? "" : "es"} · {tenant.staff_count} staff
        </p>
        {tenant.contact_email && (
          <p className="mt-0.5 truncate font-mono text-[10.5px] text-muted-foreground/80">
            {tenant.contact_name} · {tenant.contact_email}
          </p>
        )}
        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
          {tenant.plan_name || "No plan"}
          {tenant.subscription_status ? ` · ${tenant.subscription_status}` : ""}
          {tenant.period_end
            ? ` · ${tenant.subscription_status === "trialing" ? "trial ends" : "renews"} ${new Date(
                tenant.period_end,
              ).toLocaleDateString("en-GB", { timeZone: "Africa/Lagos" })}`
            : ""}
        </p>
        {tenant.status === "suspended" && tenant.suspended_reason && (
          <p className="mt-1 text-[11px] text-[hsl(var(--critical))]">{tenant.suspended_reason}</p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="outline" onClick={() => setSetupOpen(true)}>
          Setup
        </Button>
        <Button size="sm" variant="outline" onClick={() => setPlanOpen(true)}>
          Plan
        </Button>
        {tenant.status === "pending" && (
          <Button size="sm" disabled={busy} onClick={() => run(approve, { tenantId: tenant.id }, "Facility approved.")}>
            Approve
          </Button>
        )}
        {live && tenant.status !== "suspended" && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              run(
                setStatus,
                { tenantId: tenant.id, status: "suspended", reason: "Suspended by the platform operator" },
                "Facility suspended.",
              )
            }
          >
            Suspend
          </Button>
        )}
        {tenant.status === "suspended" && (
          <Button
            size="sm"
            disabled={busy}
            onClick={() => run(setStatus, { tenantId: tenant.id, status: "active" }, "Facility reactivated.")}
          >
            Reactivate
          </Button>
        )}
        {live && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() =>
              run(
                setStatus,
                { tenantId: tenant.id, status: "closed", reason: "Closed by the platform operator" },
                "Facility closed.",
              )
            }
          >
            Close
          </Button>
        )}
      </div>

      <AssignPlanDialog tenant={tenant} open={planOpen} onOpenChange={setPlanOpen} />
      <FacilitySetupDialog tenant={tenant} open={setupOpen} onOpenChange={setSetupOpen} />
    </div>
  );
}