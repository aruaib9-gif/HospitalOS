"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import BirthDate from "@/components/portal/BirthDate";
import PortalError from "@/components/portal/PortalError";
import Button from "@/components/ui-kit/Button";
import { listOpenFacilities, preRegister } from "@/lib/portal/portalActivate";
import { textFor } from "@/lib/portal/portalText";
import { usePortalAction } from "@/lib/portal/usePortal";
import SelectField from "@/components/ui/select-field";

const field = "mt-1 block h-12 w-full rounded-lg border border-input bg-card px-3 text-[16px]";
const TEXTS = [
  ["given_name", "First name", "given-name", "text"],
  ["family_name", "Surname", "family-name", "text"],
  ["phone", "Phone number", "tel", "tel"],
];

function RegisterPage() {
  const router = useRouter();
  const load = useAction(listOpenFacilities);
  const { data, error } = useQuery({ queryKey: ["portal", "facilities"], queryFn: () => load(), retry: false });
  const [form, setForm] = useState({ facilityId: "", given_name: "", family_name: "", phone: "", sex: "", birth_date: "" });
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const send = usePortalAction(preRegister, () => router.push("/portal"));

  if (error) return <PortalError error={error} />;
  if (!data) return <div className="h-48 animate-pulse rounded-xl bg-muted" />;
  if (!data.facilities.length) return <p>No hospital takes new patients online yet. Please call or visit reception.</p>;

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        send.mutate(form);
      }}
    >
      <div>
        <h1 className="text-[24px] font-semibold">New patient</h1>
        <p className="text-muted-foreground">Reception checks your ID on your first visit. Your record opens after that.</p>
      </div>
      <label className="block">
        Hospital
        <SelectField required className={field} value={form.facilityId} onChange={set("facilityId")}>
          <option value="">Choose</option>
          {data.facilities.map((f) => (
            <option key={f.id} value={f.id}>
              {[f.name, f.state].filter(Boolean).join(", ")}
            </option>
          ))}
        </SelectField>
      </label>
      {TEXTS.map(([key, label, autoComplete, type]) => (
        <label key={key} className="block">
          {label}
          <input required type={type} autoComplete={autoComplete} minLength={key === "phone" ? 7 : 1} maxLength={key === "phone" ? 20 : 80} className={field} value={form[key]} onChange={set(key)} />
        </label>
      ))}
      <label className="block">
        Sex
        <SelectField required className={field} value={form.sex} onChange={set("sex")}>
          <option value="">Choose</option>
          <option value="female">Female</option>
          <option value="male">Male</option>
          <option value="other">Other</option>
          <option value="unknown">Prefer not to say</option>
        </SelectField>
      </label>
      <BirthDate legend="Date of birth" labels={textFor("en")} onChange={(birth_date) => setForm((prev) => ({ ...prev, birth_date }))} />
      <PortalError error={send.error} />
      <Button type="submit" disabled={!form.birth_date || send.isPending} className="h-14 w-full text-[17px]">
        Send my details
      </Button>
    </form>
  );
}

export default RegisterPage;
