"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { ArrowLeft, Receipt, Search } from "lucide-react";
import { toast } from "sonner";
import { cancelPaymentLink } from "@/lib/hospital/cashier";
import { useCashierConsole, useWorkspace } from "@/lib/hospital/queries";
import { formatDateTime, formatMoney } from "@/lib/hospital/format";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import Stat from "@/components/ui-kit/Stat";
import PatientPicker from "@/components/patient/PatientPicker";
import TillPanel from "@/components/cashier/TillPanel";
import CashierTransfers from "@/components/cashier/CashierTransfers";
import CashierAccount from "@/components/cashier/CashierAccount";
import ReceiptDialog from "@/components/billing/ReceiptDialog";


function RecentReceipts({ recent, facilityName }) {
  return (
    <Panel title="Today's receipts" meta={`${recent.length}`}>
      {recent.length === 0 ? (
        <Empty title="Nothing taken yet today" icon={Receipt} />
      ) : (
        <ul className="divide-y divide-border">
          {recent.map((payment) => (
            <li key={payment.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                  {payment.receipt_number} · {payment.type}
                </p>
                <p className="truncate text-[12px]">
                  {payment.patient_name} · {formatMoney(payment.amount_kobo)} by{" "}
                  {String(payment.funding || "").replace(/_/g, " ")}
                </p>
                <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                  {formatDateTime(payment.received_at)} · {payment.received_by_name}
                </p>
              </div>
              <ReceiptDialog
                payment={payment}
                patientName={payment.patient_name}
                mrn=""
                facilityName={facilityName}
                trigger={
                  <Button size="sm" variant="ghost">
                    <Receipt className="h-3.5 w-3.5" strokeWidth={2} />
                    Receipt
                  </Button>
                }
              />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function PendingLinks({ links }) {
  const queryClient = useQueryClient();
  const cancel = useAction(cancelPaymentLink);
  const mutation = useMutation({
    mutationFn: (linkId) => cancel({ data: { linkId } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "cashier"] });
      toast.success("Payment link cancelled");
    },
  });

  if (!links.length) return null;

  return (
    <Panel title="Online payments awaiting the gateway" meta={`${links.length}`}>
      <ul className="divide-y divide-border">
        {links.map((link) => (
          <li key={link.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[11px]">{link.reference}</p>
              <p className="text-[11px] text-muted-foreground">
                {formatMoney(link.amount_kobo)} · {link.source === "portal" ? `paid online by ${link.payer_name}, not confirmed by ${link.provider} yet` : "created"} {formatDateTime(link.returned_at || link.received_at)}
              </p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              className={link.source === "portal" ? "hidden" : ""}
              disabled={mutation.isPending}
              onClick={() => mutation.mutate(link.id)}
            >
              Cancel
            </Button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function CashierConsole() {
  const [patient, setPatient] = useState(null);
  const { data, isLoading, error } = useCashierConsole();
  const { data: ws } = useWorkspace();
  const permissions = new Set(ws?.permissions || []);
  const facilityName = ws?.tenant?.name || "";

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <Link
        href="/billing"
        className="mb-4 inline-flex items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2} />
        Billing
      </Link>

      <PageHeader
        eyebrow="Cashier"
        title="Cashier console"
        description="Take money, issue a receipt and close your till. Finance sees services and amounts only — never a diagnosis."
      />

      {error && (
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
      )}

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Collected today"
          value={formatMoney(data?.today?.collected_kobo || 0)}
          hint="Receipts less refunds"
          tone="success"
        />
        <Stat label="Cash" value={formatMoney(data?.today?.cash_kobo || 0)} hint="Counts in the till" />
        <Stat label="POS / transfer" value={formatMoney((data?.today?.pos_kobo || 0) + (data?.today?.transfer_kobo || 0))} hint="Non-cash receipts" />
        <Stat
          label="Deposits taken"
          value={formatMoney(data?.today?.deposits_kobo || 0)}
          hint="Held on account, not revenue"
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="space-y-4">
          <Panel title="Find a patient" meta="account statement">
            <div className="p-5">
              <PatientPicker value={patient} onSelect={setPatient} autoFocus />
              {!patient && (
                <p className="mt-3 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                  <Search className="h-3.5 w-3.5" strokeWidth={2} />
                  Search by name, MRN or phone to open the account.
                </p>
              )}
            </div>
          </Panel>

          {patient && (
            <CashierAccount
              patient={patient}
              permissions={permissions}
              facilityName={facilityName}
            />
          )}

          <RecentReceipts recent={data?.recent || []} facilityName={facilityName} />
        </div>

        <div className="space-y-4">
          {isLoading ? (
            <div className="h-40 animate-pulse rounded-xl bg-muted" />
          ) : (
            <TillPanel
              till={data?.till || null}
              today={data?.today}
              policy={data?.till_policy}
              tills={data?.tills || []}
              permissions={permissions}
            />
          )}

          <CashierTransfers transfers={data?.transfers || []} permissions={permissions} />
          <PendingLinks links={data?.links || []} />
        </div>
      </div>
    </div>
  );
}

export default CashierConsole;
