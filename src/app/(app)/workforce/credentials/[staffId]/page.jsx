"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, BadgeCheck, Plus } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import LicenceDialog from "@/components/workforce/LicenceDialog";
import CertificationDialog from "@/components/workforce/CertificationDialog";
import VerifyDialog from "@/components/workforce/VerifyDialog";
import DocumentPanel from "@/components/workforce/DocumentPanel";
import { useStaffCredentials } from "@/lib/hospital/workforceQueries";


function CredentialProfile() {
  const { staffId } = useParams();
  const { data, isLoading, error } = useStaffCredentials(staffId);
  const [licenceDialog, setLicenceDialog] = useState(null);
  const [certDialog, setCertDialog] = useState(null);
  const [verify, setVerify] = useState(null);

  if (isLoading) {
    return <p className="py-10 text-center text-[12px] text-muted-foreground">Opening credential file…</p>;
  }
  if (error || !data) {
    return (
      <div className="space-y-3">
        <ErrorNote error={error || new Error("That credential file is not available.")} />
        <Link href="/workforce/credentials" className="text-[12px] font-medium text-primary hover:underline">
          Back to credentials
        </Link>
      </div>
    );
  }

  const { person, licences, certifications, documents, events, canManage, canVerify } = data;

  return (
    <div className="space-y-5">
      <Link href="/workforce/credentials" className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-3.5 w-3.5" /> All credentials
      </Link>

      <PageHeader
        eyebrow={person.role_name}
        title={person.full_name}
        description={`${person.required_body ? `${person.required_body} licence required for this role.` : "No professional body is tied to this role."} ${person.grade ? `Grade ${person.grade}.` : ""}`}
        actions={
          canManage ? (
            <Button onClick={() => setLicenceDialog({})}>
              <Plus className="h-3.5 w-3.5" /> Add licence
            </Button>
          ) : null
        }
      />

      <Panel title="Licences" meta={`${licences.length} on file`}>
        {licences.length === 0 ? (
          <Empty icon={BadgeCheck} title="No licence recorded" hint="Until one is added and verified this person cannot be rostered for clinical duty." />
        ) : (
          <ul className="divide-y divide-border">
            {licences.map((licence) => (
              <li key={licence.id} className="flex flex-wrap items-center gap-2 px-5 py-3">
                <span className="font-mono text-[11px] text-muted-foreground">{licence.body_code}</span>
                <span className="text-[12.5px] font-medium">{licence.licence_number}</span>
                <span className="text-[11.5px] text-muted-foreground">{licence.licence_type}</span>
                <StatusPill tone={licence.tone}>{licence.state_label}</StatusPill>
                {licence.status === "unverified" && <StatusPill tone="warning">Unverified</StatusPill>}
                <span className="ml-auto font-mono text-[10.5px] text-muted-foreground">
                  {licence.issue_date || "—"} → {licence.expiry_date}
                </span>
                <div className="flex items-center gap-1">
                  {canVerify && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setVerify({
                          subjectType: "licence",
                          subjectId: licence.id,
                          label: `${licence.body_code} ${licence.licence_number}`,
                        })
                      }
                    >
                      Verify
                    </Button>
                  )}
                  {canManage && (
                    <Button size="sm" variant="ghost" onClick={() => setLicenceDialog({ licence })}>
                      Edit
                    </Button>
                  )}
                </div>
                {licence.verified_by_name && (
                  <p className="w-full text-[11px] text-muted-foreground">
                    Verified by {licence.verified_by_name} · {String(licence.verification_method).replace(/_/g, " ")} ·{" "}
                    {String(licence.verified_at).slice(0, 10)}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel
        title="Certifications"
        meta="BLS · ACLS · PALS · NRP"
        action={
          canManage ? (
            <Button size="sm" variant="outline" onClick={() => setCertDialog({})}>
              <Plus className="h-3 w-3" /> Add
            </Button>
          ) : null
        }
      >
        {certifications.length === 0 ? (
          <Empty title="No certifications recorded" hint="Departments that require a certification — ICU needing ACLS, for example — will not roster this person until it is added." />
        ) : (
          <ul className="divide-y divide-border">
            {certifications.map((cert) => (
              <li key={cert.id} className="flex flex-wrap items-center gap-2 px-5 py-2.5">
                <StatusPill tone={cert.tone}>{cert.code}</StatusPill>
                <span className="text-[12px]">{cert.name}</span>
                <span className="text-[11px] text-muted-foreground">{cert.issuer}</span>
                <span className="ml-auto font-mono text-[10.5px] text-muted-foreground">
                  {cert.expiry_date ? `to ${cert.expiry_date}` : "no expiry"}
                </span>
                {canVerify && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setVerify({
                        subjectType: "certification",
                        subjectId: cert.id,
                        label: `${cert.code} for ${person.full_name}`,
                      })
                    }
                  >
                    Verify
                  </Button>
                )}
                {canManage && (
                  <Button size="sm" variant="ghost" onClick={() => setCertDialog({ certification: cert })}>
                    Edit
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Documents" meta="private">
          <DocumentPanel staffId={person.id} documents={documents} canUpload={canManage} />
        </Panel>

        <Panel title="Verification history" meta={`${events.length} events`}>
          {events.length === 0 ? (
            <Empty title="Nothing verified yet" hint="Every check is recorded here with who did it, when and how." />
          ) : (
            <ul className="divide-y divide-border">
              {events.map((event) => (
                <li key={event.id} className="px-5 py-2.5">
                  <div className="flex items-center gap-2">
                    <StatusPill tone={event.outcome === "verified" ? "success" : "danger"}>{event.outcome}</StatusPill>
                    <span className="text-[12px]">{event.subject_label}</span>
                    <span className="ml-auto font-mono text-[10.5px] text-muted-foreground">{String(event.at).slice(0, 16).replace("T", " ")}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {event.actor_name} · {String(event.method).replace(/_/g, " ")}
                    {event.note ? ` — ${event.note}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {licenceDialog && (
        <LicenceDialog
          staffId={person.id}
          staffName={person.full_name}
          licence={licenceDialog.licence}
          bodies={data.bodies}
          onClose={() => setLicenceDialog(null)}
        />
      )}
      {certDialog && (
        <CertificationDialog
          staffId={person.id}
          certification={certDialog.certification}
          library={data.certificationsLibrary}
          onClose={() => setCertDialog(null)}
        />
      )}
      {verify && <VerifyDialog {...verify} onClose={() => setVerify(null)} />}
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Credential file — HospitalOS</title>
      <CredentialProfile />
    </>
  );
}
