import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import Panel from "@/components/ui-kit/Panel";
import StatusPill from "@/components/ui-kit/StatusPill";
import { savePaymentSetup } from "@/lib/hospital/paymentSetup";

const Ready = ({ on }) => <StatusPill tone={on ? "success" : "warning"}>{on ? "Platform keys set" : "Platform keys missing"}</StatusPill>;

export default function PaymentSetupForm({ setting, ready }) {
  const { paystack_name: accountName, ...initial } = setting;
  const [form, setForm] = useState(initial);
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const queryClient = useQueryClient();
  const fn = useAction(savePaymentSetup);
  const save = useMutation({
    mutationFn: () => fn({ data: form }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "payment-setup"] });
      toast.success("Online payment settings saved");
    },
  });
  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <Panel title="Where the money goes" bodyClassName="space-y-5 p-5">
        <p className="text-[13px] text-muted-foreground">Each hospital has its own subaccount, linked to its own bank account. The platform operator creates it in the Paystack or Flutterwave dashboard and gives you the code.</p>
        <div className="space-y-2">
          <Ready on={ready.paystack} />
          <Field label="Paystack subaccount code" hint={accountName ? `Pays into ${accountName}. Check that this is your bank account.` : "Starts with ACCT_"}>
            <input className={inputClass} value={form.paystack_subaccount} onChange={(e) => set("paystack_subaccount", e.target.value.trim())} />
          </Field>
        </div>
        <div className="space-y-2">
          <Ready on={ready.flutterwave} />
          <Field label="Flutterwave subaccount ID" hint="Starts with RS_">
            <input className={inputClass} value={form.flutterwave_subaccount} onChange={(e) => set("flutterwave_subaccount", e.target.value.trim())} />
          </Field>
        </div>
      </Panel>
      <Panel title="What patients can do" bodyClassName="space-y-3 p-5">
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={form.online} onChange={(e) => set("online", e.target.checked)} />
          Pay bills, instalments and deposits online
        </label>
        <label className="flex items-start gap-2 text-[13px]">
          <input type="checkbox" className="mt-1" checked={form.own_accounts} onChange={(e) => set("own_accounts", e.target.checked)} />
          Get a bank account number of their own. Paystack must approve this for your business first.
        </label>
      </Panel>
      <ErrorNote error={save.error} />
      <Button type="submit" size="lg" disabled={save.isPending}>
        Save
      </Button>
    </form>
  );
}
