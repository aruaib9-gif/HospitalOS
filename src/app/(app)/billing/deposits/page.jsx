"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { ArrowLeft, PiggyBank } from "lucide-react";
import { toast } from "sonner";
import { takeDeposit } from "@/lib/hospital/billing";
import { useBillingBoard, useWorkspace } from "@/lib/hospital/queries";
import { formatMoney } from "@/lib/hospital/format";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import Stat from "@/components/ui-kit/Stat";
import PatientPicker from "@/components/patient/PatientPicker";
import SelectField from "@/components/ui/select-field";


function DepositsPage() {
  const [patient, setPatient] = useState(null);
  const [amount, setAmount] = useState("");
  const [funding, setFunding] = useState("cash");
  const [reference, setReference] = useState("");
  const { data, error } = useBillingBoard();
  const { data: ws } = useWorkspace();
  const canTake = new Set(ws?.permissions || []).has("payment.record");
  const queryClient = useQueryClient();
  const take = useAction(takeDeposit);

  const mutation = useMutation({
    mutationFn: (payload) => take({ data: payload }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "billing"] });
      toast.success(
        `${result.payment.receipt_number} issued — ${formatMoney(result.deposit_balance_kobo)} held`,
      );
      setPatient(null);
      setAmount("");
      setReference("");
    },
  });

  const submit = (event) => {
    event.preventDefault();
    if (!patient) return toast.error("Choose the patient first.");
    const naira = Number(amount);
    if (!Number.isFinite(naira) || naira <= 0) return toast.error("Enter an amount greater than zero.");
    mutation.mutate({
      patientId: patient.id,
      amountKobo: Math.round(naira * 100),
      funding,
      reference,
    });
  };

  const deposits = data?.deposits || [];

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
        eyebrow="Finance"
        title="Deposits"
        description="Money a patient pays in advance. It is held on their account and applied to an invoice later — never counted as revenue on the day it is taken."
      />

      {error && (
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
      )}

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <Stat label="Held across patients" value={formatMoney(data?.deposits_held_kobo || 0)} hint="Patient money on account" />
        <Stat label="Patients with a balance" value={deposits.length} hint="Shown below" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        {canTake && (
          <Panel title="Take a deposit" meta="receipt issued">
            <form onSubmit={submit} className="space-y-3 p-5">
              <div>
                <p className="mb-1.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                  Patient
                </p>
                <PatientPicker value={patient} onSelect={setPatient} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Amount (NGN)">
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    className={inputClass}
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                  />
                </Field>
                <Field label="Received as">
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
              </div>
              <Field label="Reference">
                <input
                  className={inputClass}
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                />
              </Field>

              <ErrorNote error={mutation.error} />

              <div className="flex justify-end">
                <Button type="submit" disabled={mutation.isPending || !patient}>
                  {mutation.isPending ? "Issuing…" : "Issue deposit receipt"}
                </Button>
              </div>
            </form>
          </Panel>
        )}

        <Panel title="Balances on account" meta={`${deposits.length} patients`}>
          {deposits.length === 0 ? (
            <Empty
              title="No deposits held"
              hint="Take one before a planned admission or a procedure."
              icon={PiggyBank}
            />
          ) : (
            <ul className="divide-y divide-border">
              {deposits.map((deposit) => (
                <li key={deposit.patient_id} className="flex items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12.5px] font-medium text-foreground">
                      {deposit.patient_name}
                    </p>
                    <p className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                      {deposit.mrn}
                    </p>
                  </div>
                  <span className="text-[12.5px] font-medium tnum">
                    {formatMoney(deposit.balance_kobo)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

export default DepositsPage;
