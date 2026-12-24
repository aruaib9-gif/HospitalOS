import { useState } from "react";
import { useAction } from "@/lib/rpc";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import StatusPill from "@/components/ui-kit/StatusPill";
import { MODULES } from "@/lib/hospital/entitlement";
import { validateSelection } from "@/lib/hospital/modules";
import { savePlan } from "@/lib/hospital/subscription";

const money = (kobo) => `₦${((kobo || 0) / 100).toLocaleString("en-NG")}`;

const normalise = (registry) =>
  registry?.length
    ? registry.map((m) => ({
        key: m.code || m.key,
        label: m.name || m.label,
        dependencies: m.dependencies || [],
        is_core: !!m.is_core,
      }))
    : MODULES.map((m) => ({ ...m, dependencies: [], is_core: false }));

export default function PlanCard({ plan, registry }) {
  const queryClient = useQueryClient();
  const save = useAction(savePlan);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const modules = normalise(registry);
  const prices = plan.module_prices || {};

  const [form, setForm] = useState({
    name: plan.name,
    price: String((plan.price_kobo || 0) / 100),
    max_branches: String(plan.max_branches ?? 1),
    max_staff: String(plan.max_staff ?? 10),
    grace_days: String(plan.grace_days ?? 14),
    dunning_days: String(plan.dunning_days ?? 3),
    modules: plan.modules || [],
    module_prices: Object.fromEntries(
      Object.entries(prices).map(([code, kobo]) => [code, String((kobo || 0) / 100)]),
    ),
    is_active: plan.is_active !== false,
  });

  const check = validateSelection(form.modules, modules);
  const addOnCandidates = modules.filter((m) => !form.modules.includes(m.key));

  const toggleModule = (key) =>
    setForm((prev) => ({
      ...prev,
      modules: prev.modules.includes(key)
        ? prev.modules.filter((m) => m !== key)
        : [...prev.modules, key],
    }));

  async function submit() {
    setBusy(true);
    try {
      await save({
        data: {
          key: plan.key,
          name: form.name,
          description: plan.description || "",
          price_kobo: Math.round(Number(form.price) * 100) || 0,
          billing_period: plan.billing_period || "monthly",
          max_branches: Number(form.max_branches) || 1,
          max_staff: Number(form.max_staff) || 1,
          modules: form.modules,
          module_prices: Object.fromEntries(
            Object.entries(form.module_prices)
              .map(([code, value]) => [code, Math.round(Number(value) * 100) || 0])
              .filter(([, kobo]) => kobo > 0),
          ),
          grace_days: Number(form.grace_days) || 0,
          dunning_days: Number(form.dunning_days) || 0,
          is_active: form.is_active,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["hos", "platform", "plans"] });
      toast.success("Plan saved.");
      setEditing(false);
    } catch (error) {
      toast.error(error.message || "That did not work.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="font-heading text-[14px] font-semibold">{plan.name}</p>
            <StatusPill tone={plan.is_active === false ? "neutral" : "primary"}>
              {plan.is_active === false ? "withdrawn" : "available"}
            </StatusPill>
          </div>
          <p className="mt-1 max-w-[52ch] text-[11.5px] leading-relaxed text-muted-foreground">
            {plan.description}
          </p>
        </div>
        <div className="text-right">
          <p className="font-heading text-[18px] font-semibold leading-none tnum">
            {money(plan.price_kobo)}
          </p>
          <p className="mt-1 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
            per {plan.billing_period || "month"}
          </p>
        </div>
      </div>

      <p className="mt-3 font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">
        {(plan.modules || []).length} modules · {plan.max_branches} branches · {plan.max_staff} staff
        · {plan.grace_days ?? 14}-day grace
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {(plan.modules || []).map((key) => (
          <span
            key={key}
            className="rounded-full bg-muted px-2 py-0.5 text-[10.5px] text-muted-foreground"
          >
            {modules.find((m) => m.key === key)?.label || key}
          </span>
        ))}
      </div>

      {editing ? (
        <div className="mt-4 space-y-3 border-t border-border pt-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Name">
              <input
                className={inputClass}
                value={form.name}
                onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
              />
            </Field>
            <Field label="Price (₦ / month)">
              <input
                type="number"
                min={0}
                step={1000}
                className={inputClass}
                value={form.price}
                onChange={(event) => setForm((prev) => ({ ...prev, price: event.target.value }))}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Branches">
                <input
                  type="number"
                  min={1}
                  className={inputClass}
                  value={form.max_branches}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, max_branches: event.target.value }))
                  }
                />
              </Field>
              <Field label="Staff">
                <input
                  type="number"
                  min={1}
                  className={inputClass}
                  value={form.max_staff}
                  onChange={(event) => setForm((prev) => ({ ...prev, max_staff: event.target.value }))}
                />
              </Field>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Grace period (days)" hint="Full access with a warning banner.">
              <input
                type="number"
                min={0}
                max={90}
                className={inputClass}
                value={form.grace_days}
                onChange={(event) => setForm((prev) => ({ ...prev, grace_days: event.target.value }))}
              />
            </Field>
            <Field label="Overdue window (days)" hint="After the period ends, before grace.">
              <input
                type="number"
                min={0}
                max={30}
                className={inputClass}
                value={form.dunning_days}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, dunning_days: event.target.value }))
                }
              />
            </Field>
          </div>

          <div>
            <p className="mb-1.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              Included modules
            </p>
            <div className="flex flex-wrap gap-1.5">
              {modules.map((module) => {
                const on = form.modules.includes(module.key);
                return (
                  <button
                    key={module.key}
                    type="button"
                    disabled={module.is_core}
                    title={
                      module.is_core
                        ? "Core module: always included"
                        : module.dependencies.length
                          ? `Requires ${module.dependencies.join(", ")}`
                          : undefined
                    }
                    onClick={() => toggleModule(module.key)}
                    className={
                      on
                        ? "rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary"
                        : "rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:bg-muted disabled:opacity-50"
                    }
                  >
                    {module.label}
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

          {addOnCandidates.length > 0 && (
            <div>
              <p className="mb-1.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                Add-on price (₦ / month, blank = not sold separately)
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {addOnCandidates.map((module) => (
                  <label key={module.key} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted-foreground">
                      {module.label}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      className={`${inputClass} w-24`}
                      value={form.module_prices[module.key] ?? ""}
                      onChange={(event) =>
                        setForm((prev) => ({
                          ...prev,
                          module_prices: {
                            ...prev.module_prices,
                            [module.key]: event.target.value,
                          },
                        }))
                      }
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 text-[12px] text-foreground">
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(event) => setForm((prev) => ({ ...prev, is_active: event.target.checked }))}
              className="h-4 w-4"
            />
            Available for new subscriptions
          </label>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={busy || !check.ok}>
              {busy ? "Saving..." : "Save plan"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex justify-end">
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            Edit plan
          </Button>
        </div>
      )}
    </div>
  );
}