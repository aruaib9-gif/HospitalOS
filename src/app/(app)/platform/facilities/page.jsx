"use client";

import { useState } from "react";
import { Building2 } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import { usePlatformHealth, usePlatformTenants } from "@/lib/hospital/queries";
import NewTenantDialog from "@/components/platform/NewTenantDialog";
import TenantRow from "@/components/platform/TenantRow";


const HEALTH = [
  { key: "tenants", label: "Facilities" },
  { key: "awaitingApproval", label: "Awaiting approval" },
  { key: "recentDenials", label: "Refused actions (24h)" },
];

function FacilityRegister() {
  const [open, setOpen] = useState(false);
  const tenants = usePlatformTenants();
  const health = usePlatformHealth();

  const items = tenants.data?.items || [];
  const counts = health.data || {};

  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-6 px-5 py-7">
      <PageHeader
        eyebrow="Operator console"
        title="Facilities"
        description="Register and approve facilities, set each one up, and suspend one that must stop clinical activity. This console holds no patient data and no clinical permission."
        actions={<Button onClick={() => setOpen(true)}>Register facility</Button>}
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {HEALTH.map((cell) => (
          <div key={cell.key} className="rounded-xl border border-border bg-card px-4 py-3">
            <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              {cell.label}
            </p>
            <p className="mt-1.5 font-heading text-[22px] font-semibold leading-none tnum">
              {counts[cell.key] ?? "—"}
            </p>
          </div>
        ))}
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
            Suspended
          </p>
          <p className="mt-1.5 font-heading text-[22px] font-semibold leading-none tnum">
            {counts.byStatus?.suspended ?? "—"}
          </p>
        </div>
      </div>

      <Panel
        title="Facility register"
        meta={items.length ? `${items.length} total` : undefined}
        bodyClassName=""
      >
        {tenants.isLoading ? (
          <p className="px-5 py-8 text-center text-[12.5px] text-muted-foreground">Loading facilities…</p>
        ) : tenants.error ? (
          <div className="p-4">
            <ErrorNote error={tenants.error} />
          </div>
        ) : items.length ? (
          items.map((tenant) => <TenantRow key={tenant.id} tenant={tenant} />)
        ) : (
          <Empty
            icon={Building2}
            title="No facilities yet"
            hint="Register the first facility. Its hospital admin is invited by email and can sign in once the facility is approved."
          />
        )}
      </Panel>

      <p className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
        <StatusPill tone="neutral">note</StatusPill>
        Approving a facility activates clinical access. Suspending blocks new clinical activity but keeps
        existing records readable to authorised staff.
      </p>

      <NewTenantDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Facilities · HospitalOS</title>
      <FacilityRegister />
    </>
  );
}
