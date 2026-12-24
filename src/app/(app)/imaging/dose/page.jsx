"use client";

import { useState } from "react";
import { useDoseReport } from "@/lib/hospital/queries";
import { modalityLabel } from "@/lib/hospital/imagingReference";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Stat from "@/components/ui-kit/Stat";
import { inputClass } from "@/components/ui-kit/Field";
import ImagingNav from "@/components/imaging/ImagingNav";


function DosePage() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const { data, error } = useDoseReport(month);
  const rows = data?.rows || [];

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Diagnostics"
        title="Radiation dose"
        description="Dose values reported by the modality, grouped by protocol. Values are stored on the study; nothing is estimated in the browser."
      />

      <div className="mt-5">
        <ImagingNav />
      </div>

      {error && <div className="mt-4"><ErrorNote error={error} /></div>}

      <div className="mt-5 flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="mb-1.5 block font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
            Month
          </span>
          <input type="month" className={inputClass} value={month} onChange={(e) => setMonth(e.target.value)} />
        </label>
        <Stat label="Studies with dose" value={data?.total || 0} />
      </div>

      <div className="mt-4">
        <Panel title="By protocol" meta={month} bodyClassName="">
          {rows.length === 0 ? (
            <Empty
              title="No dose values recorded"
              hint="Dose is captured when the modality or the PACS bridge sends DLP, CTDIvol, DAP or fluoroscopy time."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[11.5px]">
                <thead>
                  <tr className="border-b border-border text-left font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                    <th className="px-5 py-2 font-normal">Modality</th>
                    <th className="px-3 py-2 font-normal">Protocol</th>
                    <th className="px-3 py-2 text-right font-normal">Studies</th>
                    <th className="px-3 py-2 text-right font-normal">Avg DLP</th>
                    <th className="px-3 py-2 text-right font-normal">Avg CTDIvol</th>
                    <th className="px-3 py-2 text-right font-normal">DAP</th>
                    <th className="px-5 py-2 text-right font-normal">Fluoro (s)</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={`${row.modality}-${row.protocol}`} className="border-b border-border last:border-b-0">
                      <td className="px-5 py-2">{modalityLabel(row.modality)}</td>
                      <td className="px-3 py-2">{row.protocol}</td>
                      <td className="px-3 py-2 text-right tnum">{row.studies}</td>
                      <td className="px-3 py-2 text-right tnum">{row.avg_dlp || "—"}</td>
                      <td className="px-3 py-2 text-right tnum">{row.avg_ctdivol || "—"}</td>
                      <td className="px-3 py-2 text-right tnum">{Math.round(row.dap) || "—"}</td>
                      <td className="px-5 py-2 text-right tnum">{Math.round(row.fluoro) || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Radiation dose report · HospitalOS</title>
      <DosePage />
    </>
  );
}
