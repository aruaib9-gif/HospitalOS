"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import { useImagingCatalogue } from "@/lib/hospital/queries";
import { formatMoney } from "@/lib/hospital/format";
import { modalityLabel } from "@/lib/hospital/imagingReference";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import ImagingNav from "@/components/imaging/ImagingNav";
import ProcedureDialog from "@/components/imaging/ProcedureDialog";
import RoomDialog from "@/components/imaging/RoomDialog";
import ImagingSettingsForm from "@/components/imaging/ImagingSettingsForm";
import TeleradiologyPanel from "@/components/imaging/TeleradiologyPanel";


function CataloguePage() {
  const { data, isLoading, error } = useImagingCatalogue();
  const [procedure, setProcedure] = useState(null);
  const [room, setRoom] = useState(null);

  const procedures = data?.procedures || [];
  const rooms = data?.rooms || [];

  const copyKey = async (key) => {
    try {
      await navigator.clipboard.writeText(key);
      toast.success("Integration key copied");
    } catch {
      toast.error("Copy failed — select the key manually");
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Diagnostics"
        title="Imaging catalogue"
        description="Procedures, rooms, safety policy and the PACS bridge keys. Prices are charged through the billing engine at the patient's payer tariff."
      />

      <div className="mt-5">
        <ImagingNav />
      </div>

      {error && <div className="mt-4"><ErrorNote error={error} /></div>}

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <Panel
            title="Procedures"
            meta={`${procedures.length}`}
            action={<Button size="sm" onClick={() => setProcedure({})}>New</Button>}
            bodyClassName=""
          >
            {isLoading ? (
              <div className="h-32 animate-pulse rounded-b-xl bg-muted/60" />
            ) : procedures.length === 0 ? (
              <Empty title="No procedures" hint="Add the studies this facility performs." />
            ) : (
              procedures.map((item) => (
                <div key={item.id} className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-2.5 last:border-b-0">
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px]">
                      {item.name}
                      {item.contrast && (
                        <span className="ml-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
                          contrast
                        </span>
                      )}
                    </p>
                    <p className="text-[10.5px] text-muted-foreground">
                      {modalityLabel(item.modality)} · {item.code} · {formatMoney(item.price_kobo)}
                    </p>
                  </div>
                  {!item.is_active && <StatusPill tone="neutral">inactive</StatusPill>}
                  <Button size="sm" variant="ghost" onClick={() => setProcedure(item)}>Edit</Button>
                </div>
              ))
            )}
          </Panel>

          <ImagingSettingsForm setting={data?.setting} />
        </div>

        <div className="space-y-4">
          <Panel
            title="Rooms"
            meta={`${rooms.length}`}
            action={<Button size="sm" onClick={() => setRoom({})}>New</Button>}
            bodyClassName=""
          >
            {rooms.length === 0 ? (
              <Empty title="No rooms" hint="A study can only be scheduled into a room of its modality." />
            ) : (
              rooms.map((item) => (
                <div key={item.id} className="border-b border-border px-5 py-3 last:border-b-0">
                  <div className="flex items-center gap-2">
                    <p className="min-w-0 flex-1 text-[12.5px]">{item.name}</p>
                    <Button size="sm" variant="ghost" onClick={() => setRoom(item)}>Edit</Button>
                  </div>
                  <p className="text-[10.5px] text-muted-foreground">
                    {modalityLabel(item.modality)} · AE {item.ae_title || "—"} · {item.pacs_mode}
                  </p>
                  {item.integration_key && (
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <code className="min-w-0 flex-1 truncate rounded bg-muted px-1.5 py-1 font-mono text-[9.5px]">
                        {item.integration_key}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyKey(item.integration_key)}
                        className="rounded border border-border p-1 hover:bg-muted"
                        aria-label="Copy integration key"
                      >
                        <Copy className="h-3 w-3" strokeWidth={2} />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </Panel>

          <Panel title="DICOM bridge" meta="adapter">
            <div className="space-y-2 px-5 py-4 text-[11.5px] leading-relaxed text-muted-foreground">
              <p>
                This platform does not speak DICOM itself. Two endpoints are exposed for the bridge on
                your network:
              </p>
              <p className="break-all font-mono text-[10.5px] text-foreground">
                GET /api/public-routes/imaging-mwl?key=&lt;room key&gt;
              </p>
              <p className="break-all font-mono text-[10.5px] text-foreground">
                POST /api/public-routes/imaging-pacs
              </p>
              <p>
                The modality worklist bridge answers C-FIND from the first; the PACS (Orthanc or your
                own) posts the Study Instance UID back to the second. Studies are matched on the
                accession number only.
              </p>
            </div>
          </Panel>

          <TeleradiologyPanel />
        </div>
      </div>

      {procedure && <ProcedureDialog procedure={procedure.id ? procedure : null} onClose={() => setProcedure(null)} />}
      {room && <RoomDialog room={room.id ? room : null} onClose={() => setRoom(null)} />}
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Imaging catalogue · HospitalOS</title>
      <CataloguePage />
    </>
  );
}
