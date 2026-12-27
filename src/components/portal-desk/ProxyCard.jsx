import { useState } from "react";
import { toast } from "sonner";
import { createFileSignedUrl } from "@/lib/files";
import ReasonDialog from "@/components/flow/ReasonDialog";
import ProxyForm from "@/components/portal-desk/ProxyForm";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Panel from "@/components/ui-kit/Panel";
import { PROXY_TYPES, SCOPES } from "@/lib/portal/portalCore";
import { recordYouthConsent, removeProxy } from "@/lib/portal/portalStaff";
import { usePortalAction } from "@/lib/portal/usePortal";

async function openDocument(uri) {
  try {
    const { signed_url } = await createFileSignedUrl({ file_uri: uri });
    window.open(signed_url, "_blank", "noopener");
  } catch (error) {
    toast.error(error.message || "That file could not be opened.");
  }
}

export default function ProxyCard({ patient, desk }) {
  const [adding, setAdding] = useState(false);
  const [ending, setEnding] = useState(null);
  const remove = usePortalAction(removeProxy, () => setEnding(null));
  const consent = usePortalAction(recordYouthConsent);
  const canAdd = !desk.deceased && desk.age !== null;

  return (
    <Panel
      title="Parents and carers"
      action={
        canAdd &&
        !adding && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            Add
          </Button>
        )
      }
      bodyClassName="space-y-4 p-5"
    >
      {desk.proxies.length === 0 && !adding && <p className="text-[13px] text-muted-foreground">Nobody else can see this record.</p>}
      {desk.proxies.map((p) => (
        <div key={p.id} className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3 text-[13px] last:border-0 last:pb-0">
          <div>
            <p className="font-medium">
              {p.name}
              {p.status === "pending" && <span className="ml-2 font-normal text-[hsl(var(--warning))]">Code not used yet</span>}
            </p>
            <p className="text-muted-foreground">
              {PROXY_TYPES[p.type]}. {SCOPES[p.scope]}, until {p.valid_to}. {p.basis}, {p.granted_by}.
            </p>
            {p.email && <p className="text-muted-foreground">{p.email}</p>}
          </div>
          <div className="flex gap-1">
            {p.document_uri && (
              <Button size="sm" variant="ghost" onClick={() => openDocument(p.document_uri)}>
                Document
              </Button>
            )}
            {p.type === "parent" && p.status === "active" && desk.age >= desk.reduce_age && !p.youth_consent_at && (
              <Button size="sm" variant="ghost" disabled={consent.isPending} onClick={() => consent.mutate({ patientId: patient.id, proxyId: p.id })}>
                Young person agrees to full
              </Button>
            )}
            {(p.type !== "legal_authority" || desk.canManage) && (
              <Button size="sm" variant="ghost" onClick={() => setEnding(p)}>
                End
              </Button>
            )}
          </div>
        </div>
      ))}
      <ErrorNote error={consent.error} />
      {adding && <ProxyForm patient={patient} desk={desk} onDone={() => setAdding(false)} />}
      {ending && (
        <ReasonDialog
          title={`End access for ${ending.name}`}
          description="They lose access within a minute."
          confirm="End access"
          action={remove}
          onSubmit={({ reason }) => remove.mutate({ patientId: patient.id, proxyId: ending.id, reason })}
          onClose={() => setEnding(null)}
        />
      )}
    </Panel>
  );
}
