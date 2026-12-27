"use client";

import { useState } from "react";
import PatientPicker from "@/components/patient/PatientPicker";
import InviteCard from "@/components/portal-desk/InviteCard";
import Preregistrations from "@/components/portal-desk/Preregistrations";
import ProxyCard from "@/components/portal-desk/ProxyCard";
import StatusCard from "@/components/portal-desk/StatusCard";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PageHeader from "@/components/ui-kit/PageHeader";
import { usePortalDesk } from "@/lib/portal/usePortal";

function Desk({ patient }) {
  const { data: desk, error } = usePortalDesk(patient.id);
  if (error) return <ErrorNote error={error} />;
  if (!desk) return <div className="h-40 animate-pulse rounded-xl bg-muted" />;
  return (
    <>
      {desk.deceased && <p className="rounded-xl bg-muted px-4 py-3 text-[13px]">This patient is recorded as deceased. The portal is closed.</p>}
      {desk.age === null && <p className="rounded-xl bg-muted px-4 py-3 text-[13px]">Add a date of birth to this patient's record before inviting them.</p>}
      <InviteCard patient={patient} desk={desk} />
      <ProxyCard patient={patient} desk={desk} />
      <StatusCard patient={patient} desk={desk} />
    </>
  );
}

function PatientAccessPage() {
  const [patient, setPatient] = useState(null);
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-5 py-8 lg:py-10">
      <PageHeader title="Patient portal access" description="Check the person in front of you, then give them a code. They finish on their own phone." />
      <PatientPicker value={patient} onSelect={setPatient} autoFocus />
      {patient ? <Desk key={patient.id} patient={patient} /> : <Preregistrations />}
    </div>
  );
}

export default PatientAccessPage;
