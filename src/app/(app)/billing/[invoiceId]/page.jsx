"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { ArrowLeft, CreditCard, Link2, Percent, Printer, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { voidInvoice } from "@/lib/hospital/billing";
import { useInvoice, useWorkspace } from "@/lib/hospital/queries";
import { formatDateTime, formatMoney } from "@/lib/hospital/format";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import StatusPill from "@/components/ui-kit/StatusPill";
import PaymentDialog from "@/components/billing/PaymentDialog";
import RefundDialog from "@/components/billing/RefundDialog";
import PaymentLinkDialog from "@/components/billing/PaymentLinkDialog";
import DiscountDialog from "@/components/billing/DiscountDialog";
import ReceiptDialog from "@/components/billing/ReceiptDialog";


const TONE = { open: "warning", part_paid: "info", paid: "success", void: "neutral" };

function InvoiceDetail() {
  const { invoiceId } = useParams();
  const { data, isLoading, error } = useInvoice(invoiceId);
  const { data: ws } = useWorkspace();
  const permissions = new Set(ws?.permissions || []);
  const [voidOpen, setVoidOpen] = useState(false);
  const [reason, setReason] = useState("");
  const queryClient = useQueryClient();
  const voidFn = useAction(voidInvoice);

  const voidMutation = useMutation({
    mutationFn: () => voidFn({ data: { invoiceId, reason } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "billing"] });
      toast.success("Invoice voided");
      setVoidOpen(false);
    },
  });

  if (error) {
    return (
      <div className="mx-auto w-full max-w-[1000px] px-4 py-9">
        <ErrorNote error={error} />
      </div>
    );
  }

  if (isLoading || !data) {
    return (
      <div className="mx-auto w-full max-w-[1000px] space-y-3 px-4 py-9">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />
        ))}
      </div>
    );
  }

  const { invoice, patient, payments, deposit_balance_kobo: deposit } = data;
  const balance = Math.max(0, Number(invoice.total_kobo) - Number(invoice.paid_kobo));
  const canPay = permissions.has("payment.record") && invoice.status !== "paid" && invoice.status !== "void";
  const canVoid = permissions.has("billing.write") && Number(invoice.paid_kobo) === 0 && invoice.status !== "void";

  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <Link
        href="/billing"
        className="mb-4 inline-flex items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2} />
        Billing
      </Link>

      <PageHeader
        eyebrow={`Invoice ${invoice.invoice_number}`}
        title={patient.name}
        description={`${patient.mrn} · ${(invoice.payer_type || "self_pay").replace(/_/g, " ")}${patient.hmo_name ? ` · ${patient.hmo_name}` : ""} · raised ${formatDateTime(invoice.issued_at)} by ${invoice.issued_by_name}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone={TONE[invoice.status] || "neutral"}>
              {invoice.status.replace(/_/g, " ")}
            </StatusPill>
            {canPay && (
              <PaymentDialog
                invoice={invoice}
                depositKobo={deposit}
                trigger={
                  <Button>
                    <CreditCard className="h-3.5 w-3.5" strokeWidth={2} />
                    Record payment
                  </Button>
                }
              />
            )}
            {canPay && (
              <PaymentLinkDialog
                invoice={invoice}
                trigger={
                  <Button variant="outline">
                    <Link2 className="h-3.5 w-3.5" strokeWidth={2} />
                    Payment link
                  </Button>
                }
              />
            )}
            {permissions.has("discount.apply") && !["paid", "void"].includes(invoice.status) && (
              <DiscountDialog
                invoice={invoice}
                trigger={
                  <Button variant="outline">
                    <Percent className="h-3.5 w-3.5" strokeWidth={2} />
                    Discount
                  </Button>
                }
              />
            )}
            {canVoid && !voidOpen && (
              <Button variant="outline" onClick={() => setVoidOpen(true)}>
                Void invoice
              </Button>
            )}
          </div>
        }
      />

      {invoice.status === "void" && (
        <div className="mt-4 rounded-lg border border-border bg-muted/60 px-4 py-3">
          <p className="text-[11.5px] leading-relaxed text-muted-foreground">
            Voided by {invoice.voided_by_name} on {formatDateTime(invoice.voided_at)}.{" "}
            {invoice.void_reason}
          </p>
        </div>
      )}

      {voidOpen && (
        <form
          className="mt-4 flex flex-wrap items-end gap-3 rounded-lg border border-[hsl(var(--critical))]/30 bg-[hsl(var(--critical))]/[0.05] p-3.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim().length < 5) return toast.error("Give a reason for voiding.");
            voidMutation.mutate();
          }}
        >
          <Field label="Reason for voiding" className="min-w-[240px] flex-1">
            <input
              required
              autoFocus
              className={inputClass}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="e.g. raised against the wrong patient"
            />
          </Field>
          <Button type="submit" variant="danger" disabled={voidMutation.isPending}>
            {voidMutation.isPending ? "Voiding…" : "Confirm void"}
          </Button>
          <Button variant="ghost" onClick={() => setVoidOpen(false)}>
            Cancel
          </Button>
        </form>
      )}

      {voidMutation.error && (
        <div className="mt-3">
          <ErrorNote error={voidMutation.error} />
        </div>
      )}

      <div className="mt-5 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Panel title="Line items" meta={`${invoice.lines?.length || 0} lines`}>
          <ul className="divide-y divide-border">
            {(invoice.lines || []).map((line, index) => (
              <li key={`${line.code}-${index}`} className="flex items-center gap-3 px-5 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12.5px] font-medium text-foreground">{line.name}</p>
                  <p className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                    {line.code || "—"} · {line.quantity} × {formatMoney(line.unit_price_kobo)}
                  </p>
                </div>
                <span className="text-[12.5px] font-medium tnum">
                  {formatMoney(line.line_total_kobo)}
                </span>
              </li>
            ))}
          </ul>
          <dl className="space-y-1.5 border-t border-border px-5 py-3.5 text-[12px]">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Subtotal</dt>
              <dd className="tnum">{formatMoney(invoice.subtotal_kobo)}</dd>
            </div>
            {Number(invoice.discount_kobo) > 0 && (
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Discount</dt>
                <dd className="tnum">−{formatMoney(invoice.discount_kobo)}</dd>
              </div>
            )}
            {invoice.discount_status === "requested" && (
              <div className="flex justify-between text-[hsl(var(--warning))]">
                <dt>Discount {invoice.discount_percent}%</dt>
                <dd>awaiting approval</dd>
              </div>
            )}
            <div className="flex justify-between border-t border-border pt-1.5 font-medium">
              <dt>Total</dt>
              <dd className="tnum">{formatMoney(invoice.total_kobo)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Paid</dt>
              <dd className="tnum">{formatMoney(invoice.paid_kobo)}</dd>
            </div>
            <div className="flex justify-between text-[13px] font-semibold">
              <dt>Balance</dt>
              <dd className="tnum">{formatMoney(balance)}</dd>
            </div>
          </dl>
          {invoice.notes && (
            <p className="border-t border-border px-5 py-3 text-[11.5px] text-muted-foreground">
              {invoice.notes}
            </p>
          )}
        </Panel>

        <div className="space-y-4">
          <Panel title="Payments" meta={`${payments.length} receipts`}>
            {payments.length === 0 ? (
              <Empty title="Nothing received yet" hint="Record a payment to issue a receipt." />
            ) : (
              <ul className="divide-y divide-border">
                {payments.map((payment) => (
                  <li key={payment.id} className="flex items-center gap-2 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-medium tnum">
                        {formatMoney(payment.amount_kobo)}{" "}
                        <span className="font-mono text-[9.5px] uppercase tracking-wide text-muted-foreground">
                          {payment.funding}
                        </span>
                      </p>
                      <p className="font-mono text-[10px] text-muted-foreground">
                        {payment.receipt_number} · {formatDateTime(payment.received_at)}
                      </p>
                    </div>
                    <ReceiptDialog
                      payment={payment}
                      patientName={patient.name}
                      mrn={patient.mrn}
                      invoiceNumber={invoice.invoice_number}
                      lines={invoice.lines || []}
                      facilityName={ws?.tenant?.name}
                      trigger={
                        <Button size="sm" variant="ghost" aria-label="Print receipt">
                          <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </Button>
                      }
                    />
                    {permissions.has("payment.refund") && payment.type === "settlement" && (
                      <RefundDialog
                        payment={payment}
                        trigger={
                          <Button size="sm" variant="ghost" aria-label="Reverse payment">
                            <Undo2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </Button>
                        }
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <div className="rounded-xl border border-border bg-card px-4 py-3.5">
            <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              Held on account
            </p>
            <p className="mt-1 font-heading text-[19px] font-semibold tnum">{formatMoney(deposit)}</p>
            <p className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">
              A deposit is the patient's money, not revenue. It settles an invoice only when applied.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default InvoiceDetail;
