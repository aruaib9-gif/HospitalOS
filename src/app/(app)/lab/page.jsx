"use client";

import { useState } from "react";
import { FlaskConical } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Stat from "@/components/ui-kit/Stat";
import LabNav from "@/components/lab/LabNav";
import CollectionRow from "@/components/lab/CollectionRow";
import CollectDialog from "@/components/lab/CollectDialog";
import ReceiveDialog from "@/components/lab/ReceiveDialog";
import SampleRow from "@/components/lab/SampleRow";
import { useLabAlerts, useLabCollection, useWorkspace } from "@/lib/hospital/queries";


function CollectionPage() {
  const { data, isLoading, error } = useLabCollection();
  const alerts = useLabAlerts();
  const workspace = useWorkspace();
  const canCollect = (workspace.data?.permissions || []).includes("sample.collect");
  const [collectFor, setCollectFor] = useState(null);
  const [receiving, setReceiving] = useState(null);

  const orders = data?.orders || [];
  const samples = data?.samples || [];
  const rejected = orders.filter((o) => o.status === "rejected");
  const pending = orders.filter((o) => o.status !== "rejected");

  function openCollect(order) {
    setCollectFor({
      patient: {
        id: order.patient_id,
        patient_name: order.patient_name,
        mrn: order.mrn,
        sex: order.sex,
        age: order.age,
      },
      orders: orders.filter((o) => o.patient_id === order.patient_id),
    });
  }

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Diagnostics"
        title="Laboratory"
        description="Orders are priced and charged on the server. Collection is blocked unless the scanned barcode matches the patient's MRN."
      />

      <div className="mt-5">
        <LabNav alerts={alerts.data?.open_count || 0} />
      </div>

      {error && (
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
      )}

      {data?.policy?.payBeforeService && (
        <p className="mt-4 rounded-lg border border-[hsl(var(--warning))]/30 bg-[hsl(var(--warning))]/[0.06] px-3.5 py-2.5 text-[11.5px] leading-relaxed text-foreground">
          This facility collects only after the charge is paid. An urgent or STAT order may be
          collected with a stated override reason.
        </p>
      )}

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <Stat label="Awaiting collection" value={pending.length} />
        <Stat
          label="Rejected — recollect"
          value={rejected.length}
          tone={rejected.length ? "danger" : "default"}
        />
        <Stat label="Samples to receive" value={samples.length} hint="Collected, not yet accepted" />
      </div>

      <div className="mt-4 flex flex-col gap-4">
        <Panel title="Collection worklist" meta={`${orders.length}`}>
          {isLoading ? (
            <div className="space-y-3 p-5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded-lg bg-muted" />
              ))}
            </div>
          ) : orders.length === 0 ? (
            <Empty
              title="No specimens to collect"
              hint="Orders placed in the consultation rooms appear here."
              icon={FlaskConical}
            />
          ) : (
            <ul className="divide-y divide-border">
              {orders.map((order) => (
                <CollectionRow
                  key={order.id}
                  order={order}
                  onCollect={canCollect ? openCollect : null}
                />
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Samples awaiting receipt" meta={`${samples.length}`}>
          {samples.length === 0 ? (
            <Empty title="Nothing at the hatch" hint="Collected samples appear here until the bench accepts them." />
          ) : (
            <ul className="divide-y divide-border">
              {samples.map((sample) => (
                <SampleRow key={sample.id} sample={sample} onReceive={setReceiving} />
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {collectFor && (
        <CollectDialog
          open={!!collectFor}
          onOpenChange={(next) => !next && setCollectFor(null)}
          patient={collectFor.patient}
          orders={collectFor.orders}
          policy={data?.policy}
        />
      )}

      <ReceiveDialog
        open={!!receiving}
        onOpenChange={(next) => !next && setReceiving(null)}
        sample={receiving}
      />
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Specimen collection · HospitalOS</title>
      <CollectionPage />
    </>
  );
}
