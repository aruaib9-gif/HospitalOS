import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { CreditCard, Link2, Percent, PiggyBank } from "lucide-react";
import { toast } from "sonner";
import { takeDeposit } from "@/lib/hospital/billing";
import { usePatientAccount } from "@/lib/hospital/queries";
import { formatDateTime, formatMoney } from "@/lib/hospital/format";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Stat from "@/components/ui-kit/Stat";
import StatusPill from "@/components/ui-kit/StatusPill";
import PaymentDialog from "@/components/billing/PaymentDialog";
import PaymentLinkDialog from "@/components/billing/PaymentLinkDialog";
import DiscountDialog from "@/components/billing/DiscountDialog";
import AccountReceipts from "@/components/cashier/AccountReceipts";
import CashierPackages from "@/components/cashier/CashierPackages";
import SelectField from "@/components/ui/select-field";

const INVOICE_TONE = { open: "warning", part_paid: "info", paid: "success", void: "neutral" };
const CHARGE_TONE = {
  pending: "warning",
  billed: "info",
  paid: "success",
  claimed: "primary",
  written_off: "neutral",
  reversed: "danger",
};

function DepositForm({ patientId }) {
  const [amount, setAmount] = useState("");
  const [funding, setFunding] = useState("cash");
  const [reference, setReference] = useState("");
  const queryClient = useQueryClient();
  const take = useAction(takeDeposit);

  const mutation = useMutation({
    mutationFn: (payload) => take({ data: payload }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "account"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "cashier"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "finance"] });
      toast.success(
        `${result.payment.receipt_number} issued — ${formatMoney(result.deposit_balance_kobo)} held`,
      );
      setAmount("");
      setReference("");
    },
  });

  return (
    <form
      className="flex flex-wrap items-end gap-3 p-5"
      onSubmit={(event) => {
        event.preventDefault();
        const naira = Number(amount);
        if (!Number.isFinite(naira) || naira <= 0) return toast.error("Enter an amount.");
        mutation.mutate({
          patientId,
          amountKobo: Math.round(naira * 100),
          funding,
          reference,
        });
      }}
    >
      <Field label="Amount (NGN)" className="w-[150px]">
        <input
          required
          inputMode="decimal"
          className={inputClass}
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          placeholder="0.00"
        />
      </Field>
      <Field label="Received as" className="w-[150px]">
        <SelectField
          className={inputClass}
          value={funding}
          onChange={(event) => setFunding(event.target.value)}
        >
          <option value="cash">Cash</option>
          <option value="pos">POS / card</option>
          <option value="transfer">Bank transfer</option>
        </SelectField>
      </Field>
      <Field label="Reference" className="min-w-[180px] flex-1">
        <input
          className={inputClass}
          value={reference}
          onChange={(event) => setReference(event.target.value)}
          placeholder="Teller or terminal reference"
        />
      </Field>
      <Button type="submit" disabled={mutation.isPending}>
        <PiggyBank className="h-3.5 w-3.5" strokeWidth={2} />
        {mutation.isPending ? "Taking…" : "Take deposit"}
      </Button>
      <div className="w-full">
        <ErrorNote error={mutation.error} />
      </div>
    </form>
  );
}

export default function CashierAccount({ patient, permissions, facilityName }) {
  const { data, isLoading, error } = usePatientAccount(patient.id);

  if (error) {
    return (
      <Panel title="Account">
        <div className="p-5">
          <ErrorNote error={error} />
        </div>
      </Panel>
    );
  }

  if (isLoading || !data) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />
        ))}
      </div>
    );
  }

  const { patient: person, totals, invoices, charges, deposit_balance_kobo: deposit } = data;
  const canTake = permissions?.has("payment.record");

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Held on account" value={formatMoney(deposit)} hint="Deposits not yet used" />
        <Stat
          label="Outstanding"
          value={formatMoney(totals.outstanding_kobo)}
          hint="Unpaid invoices"
          tone={totals.outstanding_kobo > 0 ? "warning" : "default"}
        />
        <Stat
          label="Payer share"
          value={formatMoney(totals.covered_kobo)}
          hint="Claimable from the HMO or company"
        />
        <Stat label="Paid to date" value={formatMoney(totals.paid_kobo)} hint="Receipts less refunds" />
      </div>

      <Panel
        title="Patient"
        meta={person.payer_type?.replace(/_/g, " ")}
        action={
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            {person.mrn}
          </span>
        }
      >
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 px-5 py-3">
          <p className="text-[13px] font-medium">{person.name}</p>
          <p className="text-[11.5px] text-muted-foreground">{person.phone || "No phone"}</p>
          {person.hmo_name && (
            <p className="text-[11.5px] text-muted-foreground">
              {person.hmo_name} · {person.hmo_member_number || "no member number"}
            </p>
          )}
        </div>
      </Panel>

      {canTake && (
        <Panel title="Take a deposit" meta="money on account">
          <DepositForm patientId={person.id} />
        </Panel>
      )}

      <CashierPackages patientId={person.id} canChange={permissions?.has("billing.write")} />

      <Panel title="Invoices" meta={`${invoices.length}`}>
        {invoices.length === 0 ? (
          <Empty title="No invoices yet" hint="Charges appear here as services are delivered." />
        ) : (
          <ul className="divide-y divide-border">
            {invoices.map((invoice) => {
              const balance = Math.max(0, Number(invoice.total_kobo) - Number(invoice.paid_kobo));
              const open = ["open", "part_paid"].includes(invoice.status);
              return (
                <li key={invoice.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-[10.5px] uppercase tracking-wide text-muted-foreground">
                      {invoice.invoice_number} · {formatDateTime(invoice.issued_at)}
                    </p>
                    <p className="text-[12.5px]">
                      {formatMoney(invoice.total_kobo)}
                      {Number(invoice.covered_kobo) > 0 && (
                        <span className="text-muted-foreground">
                          {" "}
                          · payer {formatMoney(invoice.covered_kobo)}
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[12px] font-medium tnum">{formatMoney(balance)}</p>
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                      balance
                    </p>
                  </div>
                  <StatusPill tone={INVOICE_TONE[invoice.status] || "neutral"}>
                    {invoice.status.replace(/_/g, " ")}
                  </StatusPill>
                  {open && canTake && (
                    <div className="flex items-center gap-1.5">
                      <PaymentDialog
                        invoice={invoice}
                        depositKobo={deposit}
                        trigger={
                          <Button size="sm">
                            <CreditCard className="h-3.5 w-3.5" strokeWidth={2} />
                            Pay
                          </Button>
                        }
                      />
                      <PaymentLinkDialog
                        invoice={invoice}
                        trigger={
                          <Button size="sm" variant="outline">
                            <Link2 className="h-3.5 w-3.5" strokeWidth={2} />
                            Link
                          </Button>
                        }
                      />
                      {permissions?.has("discount.apply") && (
                        <DiscountDialog
                          invoice={invoice}
                          trigger={
                            <Button size="sm" variant="ghost">
                              <Percent className="h-3.5 w-3.5" strokeWidth={2} />
                              Discount
                            </Button>
                          }
                        />
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <Panel title="Charges" meta="services and amounts only">
        {charges.length === 0 ? (
          <Empty title="No charges posted" />
        ) : (
          <ul className="divide-y divide-border">
            {charges.slice(0, 20).map((charge) => (
              <li key={charge.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12.5px]">{charge.service_name}</p>
                  <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                    {charge.source_type} · {formatDateTime(charge.posted_at)}
                    {Number(charge.covered_kobo) > 0
                      ? ` · payer ${formatMoney(charge.covered_kobo)}`
                      : ""}
                  </p>
                </div>
                <span className="text-[12px] font-medium tnum">
                  {formatMoney(charge.patient_kobo || charge.amount_kobo)}
                </span>
                <StatusPill tone={CHARGE_TONE[charge.status] || "neutral"}>
                  {charge.status.replace(/_/g, " ")}
                </StatusPill>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <AccountReceipts
        payments={data.payments}
        patientName={person.name}
        mrn={person.mrn}
        facilityName={facilityName}
        permissions={permissions}
      />
    </div>
  );
}