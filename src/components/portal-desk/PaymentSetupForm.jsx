import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import Panel from "@/components/ui-kit/Panel";
import { savePaymentSetup } from "@/lib/hospital/paymentSetup";
import { signInAgain } from "@/lib/portal/usePortal";

export default function PaymentSetupForm({ setup }) {
  const { setting, ready, bank, may_change_payout: mayChange } = setup;
  const [form, setForm] = useState(setting);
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
  const connected = (ready.paystack && bank) || (ready.flutterwave && form.flutterwave_subaccount);
  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <Panel title="What patients can do" bodyClassName="space-y-3 p-5">
        {!connected && <p className="text-[13px] text-muted-foreground">Connect the bank account first.</p>}
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={form.online} disabled={!connected && !form.online} onChange={(e) => set("online", e.target.checked)} />
          Pay bills, instalments and deposits online
        </label>
        <label className="flex items-start gap-2 text-[13px]">
          <input type="checkbox" className="mt-1" checked={form.own_accounts} disabled={!connected && !form.own_accounts} onChange={(e) => set("own_accounts", e.target.checked)} />
          Get a bank account number of their own. Paystack must approve this for HospitalOS first.
        </label>
      </Panel>
      {ready.flutterwave && (
        <Panel title="Flutterwave (optional)" bodyClassName="p-5">
          <Field label="Flutterwave subaccount ID" hint="Starts with RS_. HospitalOS gives you this.">
            <input className={inputClass} disabled={!mayChange} value={form.flutterwave_subaccount} onChange={(e) => set("flutterwave_subaccount", e.target.value.trim())} />
          </Field>
        </Panel>
      )}
      <ErrorNote error={save.error} />
      {save.error?.code === "CONFIRM_FIRST" && (
        <Button variant="outline" onClick={() => signInAgain()}>
          Sign in again
        </Button>
      )}
      <Button type="submit" size="lg" disabled={save.isPending}>
        Save
      </Button>
    </form>
  );
}
