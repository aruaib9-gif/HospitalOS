"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { refreshSetup } from "@/lib/hospital/refresh";
import { UserPlus, Users } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import StaffRow from "@/components/admin/StaffRow";
import { useTeam } from "@/lib/hospital/queries";
import { inviteStaff } from "@/lib/hospital/team";
import SelectField from "@/components/ui/select-field";


const EMPTY = {
  email: "",
  full_name: "",
  phone: "",
  role_key: "doctor",
  branch_id: "",
  department_id: "",
  professional_body: "",
  licence_number: "",
  licence_expiry: "",
};

function StaffPage() {
  const { data, isLoading, error } = useTeam();
  const invite = useAction(inviteStaff);
  const queryClient = useQueryClient();
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const staff = data?.staff || [];
  const branches = data?.branches || [];
  const departments = data?.departments || [];
  const roles = data?.roles || [];

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await invite({ data: form });
      await refreshSetup(queryClient);
      toast.success("Invitation sent. They claim the role on first sign-in.");
      setForm({ ...EMPTY, role_key: form.role_key, branch_id: form.branch_id });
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
        title="Staff & roles"
        description="Roles are data: assign one per branch, or leave the branch empty for group-level access. A change takes effect on the person's next request."
      />

      <div className="grid gap-5 lg:grid-cols-[340px_1fr]">
        <Panel title="Invite staff">
          <form onSubmit={submit} className="space-y-3 p-4">
            <Field label="Work email">
              <input type="email" className={inputClass} value={form.email} onChange={set("email")} required />
            </Field>
            <Field label="Full name">
              <input className={inputClass} value={form.full_name} onChange={set("full_name")} required />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Phone">
                <input className={inputClass} value={form.phone} onChange={set("phone")} />
              </Field>
              <Field label="Role">
                <SelectField className={inputClass} value={form.role_key} onChange={set("role_key")}>
                  {roles.map((role) => (
                    <option key={role.key} value={role.key}>
                      {role.name}
                    </option>
                  ))}
                </SelectField>
              </Field>
            </div>
            <Field label="Branch">
              <SelectField className={inputClass} value={form.branch_id} onChange={set("branch_id")}>
                <option value="">All branches (group level)</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </SelectField>
            </Field>
            <Field label="Department">
              <SelectField className={inputClass} value={form.department_id} onChange={set("department_id")}>
                <option value="">Unassigned</option>
                {departments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name}
                  </option>
                ))}
              </SelectField>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Professional body">
                <input className={inputClass} value={form.professional_body} onChange={set("professional_body")} placeholder="MDCN" />
              </Field>
              <Field label="Licence number">
                <input className={inputClass} value={form.licence_number} onChange={set("licence_number")} />
              </Field>
            </div>
            <Field label="Licence expiry" hint="Stored now; enforced once clinical release gates land.">
              <input type="date" className={inputClass} value={form.licence_expiry} onChange={set("licence_expiry")} />
            </Field>
            <Button type="submit" className="w-full" disabled={busy}>
              <UserPlus className="h-3.5 w-3.5" strokeWidth={1.75} />
              {busy ? "Inviting..." : "Send invitation"}
            </Button>
          </form>
        </Panel>

        <Panel title="Staff" meta={`${staff.length}`}>
          {isLoading ? (
            <p className="px-5 py-8 text-center text-[12.5px] text-muted-foreground">Loading staff…</p>
          ) : error ? (
            <div className="p-4">
              <ErrorNote error={error} />
            </div>
          ) : staff.length ? (
            <ul>
              {staff.map((member) => (
                <StaffRow
                  key={member.id}
                  member={member}
                  branches={branches}
                  departments={departments}
                  roles={roles}
                />
              ))}
            </ul>
          ) : (
            <Empty icon={Users} title="No staff yet" hint="Invite the first clinician to get started." />
          )}
        </Panel>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Staff & roles · HospitalOS</title>
      <StaffPage />
    </>
  );
}
