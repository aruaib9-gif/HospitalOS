import { useState } from "react";
import { useAction } from "@/lib/rpc";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CreditCard } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { MODULES } from "@/lib/hospital/entitlement";
import { validateSelection } from "@/lib/hospital/modules";
import { assignPlan, setSubscriptionStatus } from "@/lib/hospital/subscription";
import { usePlans } from "@/lib/hospital/queries";
import SelectField from "@/components/ui/select-field";

const PERIODS = [1, 3, 6, 12];
const money = (kobo) => `₦${((kobo || 0) / 100).toLocaleString("en-NG")}`;

export default function AssignPlanDialog({ tenant, open, onOpenChange }) {
  const queryClient = useQueryClient();
  const { data } = usePlans();
  const assign = useAction(assignPlan);
  const setStatus = useAction(setSubscriptionStatus);

  const plans = (data?.items || []).filter((p) => p.is_active !== false);
  const registry = data?.registry || [];
  const modules = registry.length
    ? registry.map((m) => ({ key: m.code, label: m.name, dependencies: m.dependencies || [] }))
    : MODULES.map((m) => ({ ...m, dependencies: [] }));

  const [form, setForm] = useState({
    planKey: tenant?.plan_key || "professional",
    months: "12",
    addOns: [],
    notes: "",
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const selected = plans.find((p) => p.key === form.planKey) || null;
  const addOnOptions = modules.filter((m) => !(selected?.modules || []).includes(m.key));
  const check = validateSelection([...(selected?.modules || []), ...form.addOns], modules);

  const toggleAddOn = (key) =>
    setForm((prev) => ({
      ...prev,
      addOns: prev.addOns.includes(key)
        ? prev.addOns.filter((m) => m !== key)
        : [...prev.addOns, key],
    }));

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["hos", "platform"] });
    await queryClient.invalidateQueries({ queryKey: ["hos", "workspace"] });
    await queryClient.invalidateQueries({ queryKey: ["hos", "entitlement"] });
  }

  async function submit(event) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await assign({
        data: {
          tenantId: tenant.id,
          planKey: form.planKey,
          months: Number(form.months) || 1,
          addOnModules: form.addOns,
          notes: form.notes,
        },
      });
      await refresh();
      toast.success("Subscription activated.");
      onOpenChange(false);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(status, message) {
    setError(null);
    setBusy(true);
    try {
      await setStatus({ data: { tenantId: tenant.id, status } });
      await refresh();
      toast.success(message);
      onOpenChange(false);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[540px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-primary" strokeWidth={1.75} />
            Subscription · {tenant.name}
          </DialogTitle>
          <DialogDescription>
            Activating a plan sets a new billing period. A lapsed subscription blocks new clinical
            activity; existing records stay readable to authorised staff.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-3">
          <ErrorNote error={error} />

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Plan">
              <SelectField
                className={inputClass}
                value={form.planKey}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, planKey: event.target.value, addOns: [] }))
                }
              >
                {plans.map((plan) => (
                  <option key={plan.key} value={plan.key}>
                    {plan.name}
                  </option>
                ))}
              </SelectField>
            </Field>
            <Field label="Billing period">
              <SelectField
                className={inputClass}
                value={form.months}
                onChange={(event) => setForm((prev) => ({ ...prev, months: event.target.value }))}
              >
                {PERIODS.map((months) => (
                  <option key={months} value={months}>
                    {months} month{months === 1 ? "" : "s"}
                  </option>
                ))}
              </SelectField>
            </Field>
          </div>

          {selected && (
            <div className="rounded-lg border border-border bg-muted/40 p-3">
              <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                {selected.description}
              </p>
              <p className="mt-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">
                {(selected.modules || []).length} modules · {selected.max_branches} branches ·{" "}
                {selected.max_staff} staff · {selected.grace_days ?? 14}-day grace
              </p>
            </div>
          )}

          {addOnOptions.length > 0 && (
            <div>
              <p className="mb-1.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                Add-on modules
              </p>
              <div className="flex flex-wrap gap-1.5">
                {addOnOptions.map((module) => {
                  const on = form.addOns.includes(module.key);
                  const price = selected?.module_prices?.[module.key] || 0;
                  return (
                    <button
                      key={module.key}
                      type="button"
                      onClick={() => toggleAddOn(module.key)}
                      className={
                        on
                          ? "rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary"
                          : "rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:bg-muted"
                      }
                    >
                      {module.label}
                      {price > 0 ? ` · ${money(price)}` : ""}
                    </button>
                  );
                })}
              </div>
              {!check.ok && (
                <ul className="mt-2 space-y-1">
                  {check.problems.map((problem) => (
                    <li
                      key={problem}
                      className="rounded-md border border-[hsl(var(--warning))]/25 bg-[hsl(var(--warning))]/[0.06] px-2.5 py-1.5 text-[11px] leading-relaxed text-[hsl(var(--warning))]"
                    >
                      {problem}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <Field label="Note" hint="Recorded on the subscription and in the audit trail.">
            <input
              className={inputClass}
              value={form.notes}
              onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))}
              maxLength={240}
            />
          </Field>

          {tenant.plan_key && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
              <span className="mr-auto font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                Current: {tenant.subscription_status}
              </span>
              {tenant.subscription_status !== "suspended" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => changeStatus("suspended", "Subscription suspended.")}
                >
                  Suspend
                </Button>
              )}
              {tenant.subscription_status === "suspended" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => changeStatus("active", "Subscription resumed.")}
                >
                  Resume
                </Button>
              )}
              {tenant.subscription_status !== "cancelled" && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => changeStatus("cancelled", "Subscription cancelled.")}
                >
                  Cancel
                </Button>
              )}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
            <Button type="submit" disabled={busy || !check.ok}>
              {busy ? "Saving..." : "Activate plan"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}