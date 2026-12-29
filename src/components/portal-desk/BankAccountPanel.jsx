import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import BankPicker from "@/components/portal-desk/BankPicker";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import Panel from "@/components/ui-kit/Panel";
import StatusPill from "@/components/ui-kit/StatusPill";
import { formatDateTime } from "@/lib/hospital/format";
import { checkBankAccount, connectBankAccount, getBanks } from "@/lib/hospital/paymentSetup";
import { signInAgain } from "@/lib/portal/usePortal";
import { useAction } from "@/lib/rpc";

function AccountForm({ onDone, onCancel }) {
  const [bankCode, setBankCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const load = useAction(getBanks);
  const banks = useQuery({ queryKey: ["hos", "banks"], queryFn: () => load(), staleTime: Infinity });
  const check = useAction(checkBankAccount);
  const connect = useAction(connectBankAccount);
  const ready = !!bankCode && accountNumber.length === 10;
  const found = useQuery({ queryKey: ["hos", "bank-name", bankCode, accountNumber], queryFn: () => check({ data: { bankCode, accountNumber } }), enabled: ready, retry: false, staleTime: Infinity });
  const save = useMutation({ mutationFn: () => connect({ data: { bankCode, accountNumber, accountName: found.data.name } }), onSuccess: onDone });

  if (save.error?.code === "CONFIRM_FIRST") return <SignInAgain />;
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (found.data) save.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Bank">
          <BankPicker banks={banks.data?.banks || []} value={bankCode} onChange={setBankCode} />
        </Field>
        <Field label="Account number" hint="10 digits. Use the hospital's own business account.">
          <input className={`${inputClass} tnum`} inputMode="numeric" autoComplete="off" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, "").slice(0, 10))} />
        </Field>
      </div>
      {ready && found.isFetching && <p className="text-[13px] text-muted-foreground">Asking the bank for the account name</p>}
      {ready && found.data && (
        <div className="rounded-lg border border-border bg-muted/40 px-4 py-3">
          <p className="text-[12px] text-muted-foreground">The bank says this account belongs to</p>
          <p className="text-[15px] font-semibold">{found.data.name}</p>
        </div>
      )}
      <ErrorNote error={banks.error || (ready && found.error) || save.error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!ready || !found.data || save.isPending}>
          {save.isPending ? "Connecting" : "This is our account. Connect it"}
        </Button>
        {onCancel && (
          <Button variant="outline" onClick={onCancel} disabled={save.isPending}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

const SignInAgain = () => (
  <div className="space-y-3">
    <p className="text-[13px]">To protect the hospital&apos;s money, sign in again before you choose the account.</p>
    <Button onClick={() => signInAgain()}>Sign in again</Button>
  </div>
);

export default function BankAccountPanel({ setup }) {
  const { bank, ready, may_change_payout: mayChange, fresh, platform_percent: percent } = setup;
  const [changing, setChanging] = useState(false);
  const queryClient = useQueryClient();
  const done = () => {
    setChanging(false);
    queryClient.invalidateQueries({ queryKey: ["hos", "payment-setup"] });
    toast.success("Bank account connected");
  };

  return (
    <Panel title="Where the money goes" bodyClassName="space-y-4 p-5">
      <p className="text-[13px] text-muted-foreground">
        Paystack pays patients&apos; money straight into this account, less Paystack&apos;s fee{percent > 0 && ` and ${percent}% for HospitalOS`}. HospitalOS never holds it.
      </p>
      {bank && (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border px-4 py-3">
          <div>
            <p className="text-[15px] font-semibold">{bank.name}</p>
            <p className="tnum text-[13px]">{[bank.bank, bank.last4 && `ending ${bank.last4}`].filter(Boolean).join(", ")}</p>
            {bank.set_at && <p className="mt-1 text-[12px] text-muted-foreground">Connected {formatDateTime(bank.set_at)} by {bank.set_by}</p>}
          </div>
          <StatusPill tone="success">Connected</StatusPill>
        </div>
      )}
      {!ready.paystack ? (
        <p className="rounded-lg bg-muted px-4 py-3 text-[13px]">Paystack is not set up on HospitalOS yet. You can add the bank account once it is.</p>
      ) : !mayChange ? (
        <p className="text-[13px] text-muted-foreground">Only the hospital administrator can {bank ? "change" : "add"} the bank account.</p>
      ) : bank && !changing ? (
        <Button variant="outline" onClick={() => setChanging(true)}>
          Change bank account
        </Button>
      ) : fresh ? (
        <AccountForm onDone={done} onCancel={bank ? () => setChanging(false) : undefined} />
      ) : (
        <SignInAgain />
      )}
    </Panel>
  );
}
