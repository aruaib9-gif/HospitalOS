"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { Boxes } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import StatusPill from "@/components/ui-kit/StatusPill";
import { useOrg } from "@/lib/hospital/queries";
import { saveDepartment } from "@/lib/hospital/org";
import { refreshSetup } from "@/lib/hospital/refresh";
import SelectField from "@/components/ui/select-field";


const EMPTY = { id: "", name: "", code: "", branch_id: "", kind: "clinical", status: "active" };

const KINDS = ["clinical", "diagnostic", "pharmacy", "administrative"];

function DepartmentsPage() {
  const { data, isLoading, error } = useOrg();
  const save = useAction(saveDepartment);
  const queryClient = useQueryClient();
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const departments = data?.departments || [];
  const branches = data?.branches || [];

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await save({ data: { ...form, id: form.id || undefined } });
      await refreshSetup(queryClient);
      toast.success(form.id ? "Department updated." : "Department created.");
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
        title="Departments"
        description="The one list used by staff, clinics, rosters and rooms. A department with no branch applies to the whole facility."
      />

      <div className="grid gap-5 lg:grid-cols-[340px_1fr]">
        <Panel title={form.id ? "Edit department" : "Add department"}>
          <form onSubmit={submit} className="space-y-3 p-4">
            <Field label="Name">
              <input className={inputClass} value={form.name} onChange={set("name")} required minLength={2} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Code">
                <input className={inputClass} value={form.code} onChange={set("code")} required minLength={2} maxLength={12} />
              </Field>
              <Field label="Kind">
                <SelectField className={inputClass} value={form.kind} onChange={set("kind")}>
                  {KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {kind}
                    </option>
                  ))}
                </SelectField>
              </Field>
            </div>
            <Field label="Branch">
              <SelectField className={inputClass} value={form.branch_id} onChange={set("branch_id")}>
                <option value="">All branches</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </SelectField>
            </Field>
            {form.id && (
              <Field label="Status">
                <SelectField className={inputClass} value={form.status} onChange={set("status")}>
                  <option value="active">Active</option>
                  <option value="inactive">Closed</option>
                </SelectField>
              </Field>
            )}
            <div className="flex items-center gap-2 pt-1">
              <Button type="submit" disabled={busy}>
                {busy ? "Saving..." : form.id ? "Save department" : "Add department"}
              </Button>
              {form.id && (
                <Button type="button" variant="ghost" onClick={() => setForm(EMPTY)}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
        </Panel>

        <Panel title="Departments" meta={`${departments.length}`}>
          {isLoading ? (
            <p className="px-5 py-8 text-center text-[12.5px] text-muted-foreground">Loading departments…</p>
          ) : error ? (
            <div className="p-4">
              <ErrorNote error={error} />
            </div>
          ) : departments.length ? (
            <ul>
              {departments.map((dept) => (
                <li key={dept.id} className="flex items-center gap-3 border-b border-border px-5 py-3 last:border-b-0">
                  <Boxes className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.6} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 truncate text-[13px] font-medium">
                      {dept.name}
                      <span className="font-mono text-[10px] text-muted-foreground">{dept.code}</span>
                      <StatusPill tone={dept.kind === "clinical" ? "success" : "neutral"}>{dept.kind}</StatusPill>
                      {dept.status === "inactive" && <StatusPill tone="warning">closed</StatusPill>}
                    </p>
                    <p className="truncate text-[11.5px] text-muted-foreground">
                      {branches.find((b) => b.id === dept.branch_id)?.name || "All branches"}
                    </p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setForm({ ...EMPTY, ...dept, branch_id: dept.branch_id || "" })}>
                    Edit
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon={Boxes} title="No departments" hint="Add General Outpatient to start." />
          )}
        </Panel>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Departments · HospitalOS</title>
      <DepartmentsPage />
    </>
  );
}
