import { useState } from "react";
import { useAction } from "@/lib/rpc";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import StatusPill from "@/components/ui-kit/StatusPill";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { saveModule } from "@/lib/hospital/subscription";
import { useModules } from "@/lib/hospital/queries";
import SelectField from "@/components/ui/select-field";

const CATEGORIES = ["clinical", "diagnostic", "finance", "privacy", "administration"];

const EMPTY = {
  code: "",
  name: "",
  category: "clinical",
  description: "",
  dependencies: [],
  status: "active",
};

export default function ModuleCatalogue() {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useModules();
  const save = useAction(saveModule);

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);

  const registry = data?.items || [];
  const usage = new Map((data?.usage || []).map((u) => [u.code, u.plans]));
  const label = (code) => registry.find((m) => m.code === code)?.name || code;

  const edit = (module) => {
    setFormError(null);
    setForm({
      code: module.code,
      name: module.name,
      category: module.category || "clinical",
      description: module.description || "",
      dependencies: module.dependencies || [],
      status: module.status || "active",
    });
    setOpen(true);
  };

  const create = () => {
    setFormError(null);
    setForm(EMPTY);
    setOpen(true);
  };

  const toggleDep = (code) =>
    setForm((prev) => ({
      ...prev,
      dependencies: prev.dependencies.includes(code)
        ? prev.dependencies.filter((d) => d !== code)
        : [...prev.dependencies, code],
    }));

  async function submit(event) {
    event.preventDefault();
    setFormError(null);
    setBusy(true);
    try {
      await save({ data: form });
      await queryClient.invalidateQueries({ queryKey: ["hos", "platform", "modules"] });
      await queryClient.invalidateQueries({ queryKey: ["hos", "platform", "plans"] });
      toast.success("Module saved.");
      setOpen(false);
    } catch (err) {
      setFormError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title="Module catalogue"
      meta="Registry"
      action={
        <Button size="sm" variant="outline" onClick={create}>
          <Plus className="h-3.5 w-3.5" strokeWidth={2} /> New module
        </Button>
      }
    >
      {isLoading ? (
        <p className="p-4 text-[12px] text-muted-foreground">Loading modules…</p>
      ) : error ? (
        <div className="p-4">
          <ErrorNote error={error} />
        </div>
      ) : (
        <div className="divide-y divide-border">
          {registry.map((module) => (
            <div key={module.code} className="flex flex-wrap items-start gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12.5px] font-medium">{module.name}</span>
                  <span className="font-mono text-[10px] text-muted-foreground">{module.code}</span>
                  {module.is_core && <StatusPill tone="info">core</StatusPill>}
                  {module.status === "retired" && <StatusPill tone="neutral">retired</StatusPill>}
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  {module.description}
                </p>
                <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground/80">
                  {module.category} · requires{" "}
                  {(module.dependencies || []).length
                    ? module.dependencies.map(label).join(", ")
                    : "nothing"}{" "}
                  · in {usage.get(module.code) || 0} plan{(usage.get(module.code) || 0) === 1 ? "" : "s"}
                </p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => edit(module)}>
                Edit
              </Button>
            </div>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>Module</DialogTitle>
            <DialogDescription>
              A module is the unit a plan sells and the gate every permission sits behind. A
              dependency is enforced whenever a plan or a grant includes the module.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={submit} className="space-y-3">
            <ErrorNote error={formError} />

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Code" hint="Lowercase, cannot change once used.">
                <input
                  className={inputClass}
                  value={form.code}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, code: event.target.value.toLowerCase() }))
                  }
                  required
                />
              </Field>
              <Field label="Name">
                <input
                  className={inputClass}
                  value={form.name}
                  onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                  required
                />
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Category">
                <SelectField
                  className={inputClass}
                  value={form.category}
                  onChange={(event) => setForm((prev) => ({ ...prev, category: event.target.value }))}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </SelectField>
              </Field>
              <Field label="Status">
                <SelectField
                  className={inputClass}
                  value={form.status}
                  onChange={(event) => setForm((prev) => ({ ...prev, status: event.target.value }))}
                >
                  <option value="active">active</option>
                  <option value="retired">retired</option>
                </SelectField>
              </Field>
            </div>

            <Field label="Description">
              <input
                className={inputClass}
                value={form.description}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, description: event.target.value }))
                }
                maxLength={240}
              />
            </Field>

            <div>
              <p className="mb-1.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                Requires
              </p>
              <div className="flex flex-wrap gap-1.5">
                {registry
                  .filter((m) => m.code !== form.code)
                  .map((m) => {
                    const on = form.dependencies.includes(m.code);
                    return (
                      <button
                        key={m.code}
                        type="button"
                        onClick={() => toggleDep(m.code)}
                        className={
                          on
                            ? "rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary"
                            : "rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:bg-muted"
                        }
                      >
                        {m.name}
                      </button>
                    );
                  })}
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Saving..." : "Save module"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}