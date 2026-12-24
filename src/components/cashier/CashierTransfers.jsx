import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { ArrowLeftRight, Check, X } from "lucide-react";
import { logTransfer, matchTransfer, rejectTransfer } from "@/lib/hospital/cashier";
import { usePatientAccount } from "@/lib/hospital/queries";
import { formatDateTime, formatMoney } from "@/lib/hospital/format";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PatientPicker from "@/components/patient/PatientPicker";
import SelectField from "@/components/ui/select-field";

function MatchForm({ payment, onDone }) {
  const { data } = usePatientAccount(payment.patient_id);
  const [invoiceId, setInvoiceId] = useState("");
  const queryClient = useQueryClient();
  const match = useAction(matchTransfer);

  const open = (data?.invoices || []).filter((i) => ["open", "part_paid"].includes(i.status));

  const mutation = useMutation({
    mutationFn: () => match({ data: { paymentId: payment.id, invoiceId } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "cashier"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "account"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "finance"] });
      toast.success("Transfer matched and the invoice settled");
      onDone();
    },
  });

  return (
    <form
      className="flex flex-wrap items-end gap-2 border-t border-border px-5 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!invoiceId) return toast.error("Choose the invoice this transfer settles.");
        mutation.mutate();
      }}
    >
      <Field label="Apply to invoice" className="min-w-[220px] flex-1">
        <SelectField
          className={inputClass}
          value={invoiceId}
          onChange={(event) => setInvoiceId(event.target.value)}
        >
          <option value="">Choose an open invoice…</option>
          {open.map((invoice) => (
            <option key={invoice.id} value={invoice.id}>
              {invoice.invoice_number} — {formatMoney(invoice.balance_kobo)} due
            </option>
          ))}
        </SelectField>
      </Field>
      <Button type="submit" size="sm" disabled={mutation.isPending}>
        <Check className="h-3.5 w-3.5" strokeWidth={2} />
        Match
      </Button>
      <Button size="sm" variant="ghost" onClick={onDone}>
        Cancel
      </Button>
      <div className="w-full">
        <ErrorNote error={mutation.error} />
      </div>
    </form>
  );
}

export default function CashierTransfers({ transfers = [], permissions }) {
  const [patient, setPatient] = useState(null);
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [matching, setMatching] = useState(null);
  const queryClient = useQueryClient();

  const log = useAction(logTransfer);
  const reject = useAction(rejectTransfer);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["hos", "cashier"] });
    queryClient.invalidateQueries({ queryKey: ["hos", "finance"] });
  };

  const logMutation = useMutation({
    mutationFn: (payload) => log({ data: payload }),
    onSuccess: (result) => {
      toast.success(`Transfer ${result.reference} logged for reconciliation`);
      setPatient(null);
      setAmount("");
      setReference("");
      refresh();
    },
  });

  const rejectMutation = useMutation({
    mutationFn: (paymentId) =>
      reject({ data: { paymentId, note: "No matching credit on the bank statement" } }),
    onSuccess: () => {
      toast.success("Transfer rejected");
      refresh();
    },
  });

  const canReconcile = permissions?.has("billing.write");

  return (
    <Panel title="Transfers" meta={`${transfers.length} unmatched`}>
      <form
        className="flex flex-wrap items-end gap-3 border-b border-border p-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!patient) return toast.error("Choose the patient first.");
          const naira = Number(amount);
          if (!Number.isFinite(naira) || naira <= 0) return toast.error("Enter an amount.");
          if (reference.trim().length < 3) return toast.error("Enter the bank reference.");
          logMutation.mutate({
            patientId: patient.id,
            amountKobo: Math.round(naira * 100),
            reference,
          });
        }}
      >
        <div className="min-w-[240px] flex-1">
          <PatientPicker value={patient} onSelect={setPatient} />
        </div>
        <Field label="Amount (NGN)" className="w-[140px]">
          <input
            inputMode="decimal"
            className={inputClass}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0.00"
          />
        </Field>
        <Field label="Bank reference" className="w-[170px]">
          <input
            className={inputClass}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            placeholder="e.g. FBN-8842190"
          />
        </Field>
        <Button type="submit" variant="outline" disabled={logMutation.isPending}>
          <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={2} />
          {logMutation.isPending ? "Logging…" : "Log transfer"}
        </Button>
        <div className="w-full">
          <ErrorNote error={logMutation.error} />
        </div>
      </form>

      {transfers.length === 0 ? (
        <Empty
          title="No unmatched transfers"
          hint="A transfer logged at the desk waits here until it is matched to an invoice."
        />
      ) : (
        <ul className="divide-y divide-border">
          {transfers.map((payment) => (
            <li key={payment.id}>
              <div className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] font-medium">{payment.patient_name}</p>
                  <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                    {payment.reference} · {formatDateTime(payment.received_at)} ·{" "}
                    {payment.received_by_name}
                  </p>
                </div>
                <span className="text-[12px] font-medium tnum">
                  {formatMoney(payment.amount_kobo)}
                </span>
                {canReconcile && (
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setMatching(matching === payment.id ? null : payment.id)}
                    >
                      Match
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={rejectMutation.isPending}
                      onClick={() => rejectMutation.mutate(payment.id)}
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={2} />
                      Reject
                    </Button>
                  </div>
                )}
              </div>
              {matching === payment.id && (
                <MatchForm payment={payment} onDone={() => setMatching(null)} />
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}