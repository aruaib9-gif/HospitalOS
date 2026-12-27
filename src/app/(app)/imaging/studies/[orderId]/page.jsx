"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { ArrowLeft, Image as ImageIcon, MonitorPlay } from "lucide-react";
import { createFileSignedUrl } from "@/lib/files";
import { markArrived, startStudy } from "@/lib/hospital/imaging";
import { issueViewerGrant } from "@/lib/hospital/imagingReporting";
import { useImagingStudy, useImagingCatalogue, useWorkspace } from "@/lib/hospital/queries";
import { formatDateTime } from "@/lib/hospital/format";
import { modalityLabel } from "@/lib/hospital/imagingReference";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import ImagingNav from "@/components/imaging/ImagingNav";
import ReportEditor from "@/components/imaging/ReportEditor";
import ReleasePanel from "@/components/portal-desk/ReleasePanel";
import ChecklistDialog from "@/components/imaging/ChecklistDialog";
import ApproveDialog from "@/components/imaging/ApproveDialog";
import ScheduleDialog from "@/components/imaging/ScheduleDialog";
import PreauthDialog from "@/components/imaging/PreauthDialog";
import ReleaseDialog from "@/components/imaging/ReleaseDialog";


function StudyPage() {
  const { orderId } = useParams();
  const { data, isLoading, error } = useImagingStudy(orderId);
  const catalogue = useImagingCatalogue();
  const workspace = useWorkspace();
  const permissions = new Set(workspace.data?.permissions || []);
  const queryClient = useQueryClient();

  const viewer = useAction(issueViewerGrant);
  const arrived = useAction(markArrived);
  const start = useAction(startStudy);

  const [checklistOpen, setChecklistOpen] = useState(false);
  const [approveOpen, setApproveOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [preauthOpen, setPreauthOpen] = useState(false);
  const [releaseOpen, setReleaseOpen] = useState(false);
  const [fileUrls, setFileUrls] = useState({});

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["hos", "imaging"] });

  const viewerMutation = useMutation({
    mutationFn: () => viewer({ data: { orderId } }),
    onSuccess: (result) => {
      window.open(result.url, "_blank", "noopener");
      if (!result.configured) {
        toast.warning(
          "No web DICOM viewer is configured. The link carries the Study Instance UID to the PACS.",
        );
      }
    },
  });

  const arriveMutation = useMutation({
    mutationFn: () => arrived({ data: { orderId } }),
    onSuccess: () => { refresh(); toast.success("Marked arrived"); },
  });

  const startMutation = useMutation({
    mutationFn: () => start({ data: { orderId } }),
    onSuccess: () => { refresh(); toast.success("Study in progress"); },
  });

  const openFile = async (document) => {
    if (fileUrls[document.id]) {
      window.open(fileUrls[document.id], "_blank", "noopener");
      return;
    }
    const { signed_url } = await createFileSignedUrl({
      file_uri: document.file_uri,
    });
    setFileUrls((prev) => ({ ...prev, [document.id]: signed_url }));
    window.open(signed_url, "_blank", "noopener");
  };

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-[1120px] px-4 py-9">
        <div className="h-6 w-56 animate-pulse rounded bg-muted" />
        <div className="mt-4 h-64 animate-pulse rounded-xl bg-muted" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto w-full max-w-[720px] px-4 py-9">
        <ErrorNote error={error || new Error("That study is not available to you.")} />
      </div>
    );
  }

  const { order, patient, studies, priors, images, setting, capabilities, checklist } = data;
  const side = order.laterality && order.laterality !== "none" ? order.laterality.toUpperCase() : "";
  const hasPacsStudy = (studies || []).some((s) => s.reconciliation_status === "matched");

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <div className="no-print">
        <Link
          href="/imaging/reporting"
          className="mb-3 inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3 w-3" strokeWidth={2} /> Worklist
        </Link>

        <PageHeader
          eyebrow={`${modalityLabel(order.modality)} · ${order.accession_number || order.order_number}`}
          title={`${order.patient_name}${side ? ` — ${side}` : ""}`}
          description={`${order.procedure_name} · requested by ${order.requested_by_name} · ${formatDateTime(
            order.requested_at,
          )}`}
        />

        <div className="mt-4">
          <ImagingNav />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <StatusPill tone={order.status === "released" ? "success" : "info"}>
            {String(order.status).replace(/_/g, " ")}
          </StatusPill>
          <StatusPill tone={order.urgency === "stat" ? "danger" : "neutral"}>{order.urgency}</StatusPill>
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            {patient?.age != null ? `${patient.age}y` : ""} {patient?.sex || ""} · {patient?.mrn}
          </span>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {order.status === "scheduled" && capabilities.schedule && (
              <Button size="sm" onClick={() => arriveMutation.mutate()}>Mark arrived</Button>
            )}
            {order.status === "arrived" && !checklist?.passed && capabilities.perform && (
              <Button size="sm" onClick={() => setChecklistOpen(true)}>Safety checklist</Button>
            )}
            {order.status === "arrived" && checklist?.passed && capabilities.perform && (
              <Button size="sm" onClick={() => startMutation.mutate()}>Start study</Button>
            )}
            {order.status === "awaiting_approval" && capabilities.approve && (
              <Button size="sm" onClick={() => setApproveOpen(true)}>Radiologist decision</Button>
            )}
            {order.status === "awaiting_preauth" && permissions.has("preauth.request") && (
              <Button size="sm" onClick={() => setPreauthOpen(true)}>Pre-authorise</Button>
            )}
            {["requested", "protocolled"].includes(order.status) && capabilities.schedule && (
              <Button size="sm" onClick={() => setScheduleOpen(true)}>Schedule</Button>
            )}
            {hasPacsStudy && (
              <Button size="sm" variant="outline" onClick={() => viewerMutation.mutate()} disabled={viewerMutation.isPending}>
                <MonitorPlay className="h-3.5 w-3.5" strokeWidth={2} /> View images
              </Button>
            )}
            {capabilities.releaseImages && (
              <Button size="sm" variant="outline" onClick={() => setReleaseOpen(true)}>Release images</Button>
            )}
          </div>
        </div>

        <ErrorNote error={viewerMutation.error || arriveMutation.error || startMutation.error} />

        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-4">
            <Panel title="Request" meta={order.order_number}>
              <div className="space-y-2 px-5 py-4">
                <p className="text-[12.5px] leading-relaxed">
                  <span className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                    Indication{" "}
                  </span>
                  {order.clinical_indication}
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-muted-foreground">
                  {order.room_name && <span>Room: {order.room_name}</span>}
                  {order.scheduled_at && <span>Scheduled: {formatDateTime(order.scheduled_at)}</span>}
                  {order.contrast && <span>Contrast</span>}
                  {order.pregnancy_status && order.pregnancy_status !== "not_applicable" && (
                    <span>Pregnancy: {order.pregnancy_status.replace(/_/g, " ")}</span>
                  )}
                  {order.preauth_required && (
                    <span>
                      Pre-auth: {order.preauth_status}
                      {order.preauth_reference ? ` (${order.preauth_reference})` : ""}
                    </span>
                  )}
                  {order.protocol_note && <span>Protocol: {order.protocol_note}</span>}
                </div>
                {order.hold_reason && (
                  <p className="text-[11.5px] leading-relaxed text-[hsl(var(--critical))]">
                    {order.hold_reason}
                  </p>
                )}
                {checklist?.blocking_reasons?.length > 0 && (
                  <ul className="list-disc space-y-1 pl-4 text-[11.5px] leading-relaxed text-[hsl(var(--critical))]">
                    {checklist.blocking_reasons.map((block) => <li key={block}>{block}</li>)}
                  </ul>
                )}
              </div>
            </Panel>

            <div className="print-sheet">
              <ReportEditor data={data} />
            </div>

            <ReleasePanel orderId={orderId} />

            <Panel title="Images" meta={`${(images || []).length} uploaded`}>
              <div className="space-y-2 px-5 py-4">
                {hasPacsStudy ? (
                  <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                    Stored in PACS. The viewer is launched with a token that expires in ten minutes;
                    access is checked here and audited.
                    {!setting.viewer_url && " No web viewer is configured for this facility."}
                  </p>
                ) : null}
                {(images || []).length === 0 && !hasPacsStudy ? (
                  <Empty title="No images yet" hint="DICOM studies arrive from the PACS bridge; ultrasound key images are uploaded from the worklist." />
                ) : (
                  (images || []).map((document) => (
                    <button
                      key={document.id}
                      type="button"
                      onClick={() => openFile(document)}
                      className="flex w-full items-center gap-2 rounded-lg border border-border px-3 py-2 text-left text-[12px] hover:bg-muted"
                    >
                      <ImageIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={2} />
                      <span className="min-w-0 flex-1 truncate">{document.file_name}</span>
                      <span className="text-[10.5px] text-muted-foreground">open</span>
                    </button>
                  ))
                )}
              </div>
            </Panel>
          </div>

          <div className="space-y-4">
            <Panel title="Priors" meta={`${(priors || []).length}`}>
              <div className="space-y-2 px-5 py-4">
                {(priors || []).length === 0 ? (
                  <p className="text-[11.5px] text-muted-foreground">
                    No earlier {modalityLabel(order.modality)} studies for this patient.
                  </p>
                ) : (
                  priors.map((prior) => (
                    <Link
                      key={prior.id}
                      href={`/imaging/studies/${prior.id}`}
                      className="block rounded-lg border border-border px-3 py-2 hover:bg-muted"
                    >
                      <p className="text-[12px] font-medium">{prior.procedure_name}</p>
                      <p className="text-[10.5px] text-muted-foreground">
                        {formatDateTime(prior.released_at || prior.requested_at)} ·{" "}
                        {prior.accession_number || prior.order_number}
                      </p>
                    </Link>
                  ))
                )}
              </div>
            </Panel>

            {(data.doses || []).length > 0 && (
              <Panel title="Dose" meta="modality">
                <div className="space-y-1 px-5 py-4 text-[11.5px]">
                  {data.doses.map((dose) => (
                    <p key={dose.id}>
                      DLP {dose.dlp_mgycm || "—"} · CTDIvol {dose.ctdivol_mgy || "—"} · DAP{" "}
                      {dose.dap_gycm2 || "—"}
                    </p>
                  ))}
                </div>
              </Panel>
            )}

            {(data.findings || []).length > 0 && (
              <Panel title="Critical findings">
                <div className="space-y-2 px-5 py-4">
                  {data.findings.map((finding) => (
                    <div key={finding.id} className="rounded-lg border border-border px-3 py-2">
                      <p className="text-[12px] font-medium">{finding.category}</p>
                      <p className="text-[10.5px] text-muted-foreground">
                        {finding.status} · notified {finding.notified_to_name}
                      </p>
                    </div>
                  ))}
                </div>
              </Panel>
            )}
          </div>
        </div>
      </div>

      {checklistOpen && (
        <ChecklistDialog order={order} checklist={checklist} onClose={() => setChecklistOpen(false)} />
      )}
      {approveOpen && <ApproveDialog order={order} onClose={() => setApproveOpen(false)} />}
      {scheduleOpen && (
        <ScheduleDialog
          order={order}
          rooms={catalogue.data?.rooms || []}
          onClose={() => setScheduleOpen(false)}
        />
      )}
      {preauthOpen && <PreauthDialog order={order} onClose={() => setPreauthOpen(false)} />}
      {releaseOpen && <ReleaseDialog order={order} onClose={() => setReleaseOpen(false)} />}
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Imaging study · HospitalOS</title>
      <StudyPage />
    </>
  );
}
