"use client";

import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import RefundApprovalRow from "@/components/billing/RefundApprovalRow";
import DiscountApprovalRow from "@/components/billing/DiscountApprovalRow";
import { useApprovals, useWorkspace } from "@/lib/hospital/queries";


function ApprovalsPage() {
  const { data, isLoading, error } = useApprovals();
  const { data: ws } = useWorkspace();
  const permissions = new Set(ws?.permissions || []);
  const myName = ws?.staff?.full_name || "";

  const refunds = data?.refunds || [];
  const discounts = data?.discounts || [];

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Finance"
        title="Approvals"
        description="Refunds and discounts above the cashier's limit wait here. The person who asked for one can never approve it."
        actions={
          <Link
            href="/billing"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2} />
            Billing
          </Link>
        }
      />

      <ErrorNote error={error} />

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Panel title="Refunds" meta={`${refunds.length} open`}>
          {isLoading && <p className="px-5 py-6 text-[12px] text-muted-foreground">Loading…</p>}
          {!isLoading && refunds.length === 0 && (
            <div className="px-5 py-8">
              <Empty icon={ShieldCheck} title="No refunds waiting" hint="Approved refunds stay listed until they are paid out at the desk." />
            </div>
          )}
          <ul className="divide-y divide-border">
            {refunds.map((refund) => (
              <RefundApprovalRow
                key={refund.id}
                refund={refund}
                permissions={permissions}
                myName={myName}
              />
            ))}
          </ul>
        </Panel>

        <Panel title="Discounts" meta={`${discounts.length} open`}>
          {isLoading && <p className="px-5 py-6 text-[12px] text-muted-foreground">Loading…</p>}
          {!isLoading && discounts.length === 0 && (
            <div className="px-5 py-8">
              <Empty icon={ShieldCheck} title="No discounts waiting" hint="Anything above the limit set in facility settings appears here." />
            </div>
          )}
          <ul className="divide-y divide-border">
            {discounts.map((invoice) => (
              <DiscountApprovalRow
                key={invoice.id}
                invoice={invoice}
                permissions={permissions}
                myName={myName}
              />
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

export default ApprovalsPage;
