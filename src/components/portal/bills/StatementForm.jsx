import { useState } from "react";
import DownloadButton from "@/components/portal/DownloadButton";
import TextField from "@/components/portal/TextField";
import { addMonths, dayOf } from "@/lib/hospital/accountCore";
import { downloadStatement } from "@/lib/portal/portalBills";

export default function StatementForm({ person }) {
  const [today] = useState(() => dayOf(new Date().toISOString()));
  const [from, setFrom] = useState(() => addMonths(today, -3));
  const [to, setTo] = useState(today);
  return (
    <section>
      <h2 className="text-[18px] font-semibold">Statement</h2>
      <div className="mt-2 rounded-xl border border-border bg-card px-4 py-4">
        <p className="text-[15px]">All charges, payments and balances between two dates.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <TextField label="From" type="date" max={to} value={from} onChange={(event) => setFrom(event.target.value)} />
          <TextField label="To" type="date" min={from} max={today} value={to} onChange={(event) => setTo(event.target.value)} />
        </div>
        {from && to && <DownloadButton serverFn={downloadStatement} request={{ patientId: person.id, from, to }} label="Download statement" />}
      </div>
    </section>
  );
}
