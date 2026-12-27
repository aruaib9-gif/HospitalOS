"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { Building2 } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import StatusPill from "@/components/ui-kit/StatusPill";
import { useOrg } from "@/lib/hospital/queries";
import { saveBranch } from "@/lib/hospital/org";
import { refreshSetup } from "@/lib/hospital/refresh";
import SelectField from "@/components/ui/select-field";


const EMPTY = { id: "", name: "", code: "", address: "", state: "", phone: "", status: "active" };

function BranchesPage() {
  const { data, isLoading, error } = useOrg();
  const save = useAction(saveBranch);
  const queryClient = useQueryClient();
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const branches = data?.branches || [];

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await save({ data: { ...form, id: form.id || undefined } });
      await refreshSetup(queryClient);
      await queryClient.invalidateQueries({ queryKey: ["hos", "workspace"] });
      toast.success(form.id ? "Branch updated." : "Branch created.");
      setForm(EMPTY);
    } catch (err) {
      toast.error(err.message || "That did not work.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-6 px-5 py-7">
      <PageHeader
        eyebrow="Facility administration"
        title="Branches"
        description="A branch is a physical site. Staff are assigned to branches; clinical lists and new encounters are scoped to them."
      />

      <div className="grid gap-5 lg:grid-cols-[340px_1fr]">
        <Panel title={form.id ? "Edit branch" : "Add branch"}>
          <form onSubmit={submit} className="space-y-3 p-4">
            <Field label="Name">
              <input className={inputClass} value={form.name} onChange={set("name")} required minLength={2} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Code">
                <input
                  className={inputClass}
                  value={form.code}
                  onChange={set("code")}
                  required
                  minLength={2}
                  maxLength={12}
                />
              </Field>
              <Field label="Status">
                <SelectField className={inputClass} value={form.status} onChange={set("status")}>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </SelectField>
              </Field>
            </div>
            <Field label="Address">
              <input className={inputClass} value={form.address} onChange={set("address")} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="State">
                <input className={inputClass} value={form.state} onChange={set("state")} />
              </Field>
              <Field label="Phone">
                <input className={inputClass} value={form.phone} onChange={set("phone")} />
              </Field>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <Button type="submit" disabled={busy}>
                {busy ? "Saving..." : form.id ? "Save branch" : "Add branch"}
              </Button>
              {form.id && (
                <Button type="button" variant="ghost" onClick={() => setForm(EMPTY)}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
        </Panel>

        <Panel title="Sites" meta={`${branches.length}`}>
          {isLoading ? (
            <p className="px-5 py-8 text-center text-[12.5px] text-muted-foreground">Loading branches…</p>
          ) : error ? (
            <div className="p-4">
              <ErrorNote error={error} />
            </div>
          ) : branches.length ? (
            <ul>
              {branches.map((branch) => (
                <li
                  key={branch.id}
                  className="flex items-center gap-3 border-b border-border px-5 py-3 last:border-b-0"
                >
                  <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.6} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 truncate text-[13px] font-medium">
                      {branch.name}
                      <span className="font-mono text-[10px] text-muted-foreground">{branch.code}</span>
                      {branch.is_primary && <StatusPill tone="primary">primary</StatusPill>}
                      {branch.status !== "active" && <StatusPill tone="neutral">inactive</StatusPill>}
                    </p>
                    <p className="truncate text-[11.5px] text-muted-foreground">
                      {[branch.address, branch.state, branch.phone].filter(Boolean).join(" · ") || "No address"}
                    </p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setForm({ ...EMPTY, ...branch })}>
                    Edit
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon={Building2} title="No branches" hint="Add the first site to start assigning staff." />
          )}
        </Panel>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Branches · HospitalOS</title>
      <BranchesPage />
    </>
  );
}
