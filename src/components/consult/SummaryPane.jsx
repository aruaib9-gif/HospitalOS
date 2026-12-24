import { AlertTriangle, Pill, Plus, ShieldCheck, Stethoscope } from "lucide-react";
import { formatDateTime } from "@/lib/hospital/format";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import AllergyDialog from "@/components/consult/AllergyDialog";

const SEVERITY_TONE = {
  mild: "warning",
  moderate: "warning",
  severe: "danger",
  life_threatening: "danger",
};

function Row({ children }) {
  return <li className="px-4 py-2 text-[12px] leading-relaxed">{children}</li>;
}

export default function SummaryPane({ data }) {
  const { allergies, problems, medications, results, priorEncounters, encounter, patient } = data;
  const known = (allergies.items || []).filter((a) => !a.nka);

  return (
    <div className="space-y-4">
      <Panel
        title="Allergies"
        meta={allergies.recorded ? (allergies.nka ? "NKA" : `${known.length}`) : "not recorded"}
        action={
          <AllergyDialog
            patientId={patient.id}
            encounterId={encounter.id}
            trigger={
              <Button size="sm" variant="ghost">
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                Add
              </Button>
            }
          />
        }
      >
        {!allergies.recorded ? (
          <div className="flex items-start gap-2 px-4 py-3">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(var(--warning))]"
              strokeWidth={2}
            />
            <p className="text-[11.5px] leading-relaxed text-muted-foreground">
              Allergy status is blank. Record a reaction or confirm “no known allergies” before
              signing a note that carries a prescription.
            </p>
          </div>
        ) : allergies.nka ? (
          <p className="flex items-center gap-1.5 px-4 py-3 text-[12px] text-[hsl(var(--success))]">
            <ShieldCheck className="h-3.5 w-3.5" strokeWidth={2} />
            No known allergies, confirmed by {allergies.items[0]?.recorded_by_name || "staff"}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {known.map((allergy) => (
              <Row key={allergy.id}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium">{allergy.substance}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {allergy.reaction || "reaction not described"} · {allergy.verification}
                    </p>
                  </div>
                  <StatusPill tone={SEVERITY_TONE[allergy.severity] || "warning"}>
                    {String(allergy.severity).replace(/_/g, " ")}
                  </StatusPill>
                </div>
              </Row>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Active problems" meta={`${problems.length}`}>
        {problems.length === 0 ? (
          <p className="px-4 py-3 text-[11.5px] text-muted-foreground">
            No problems on the list yet. A diagnosis marked final joins it.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {problems.map((problem) => (
              <Row key={problem.id}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium">{problem.display}</p>
                    <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                      {problem.code || "uncoded"} · {problem.type} · since {problem.onset_date || "—"}
                    </p>
                  </div>
                  <StatusPill tone={problem.status === "chronic" ? "warning" : "danger"}>
                    {problem.status}
                  </StatusPill>
                </div>
              </Row>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Current medication" meta={`${medications.length}`}>
        {medications.length === 0 ? (
          <p className="px-4 py-3 text-[11.5px] text-muted-foreground">Nothing prescribed.</p>
        ) : (
          <ul className="divide-y divide-border">
            {medications.map((med) => (
              <Row key={med.id}>
                <div className="flex items-start gap-2">
                  <Pill className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={2} />
                  <div className="min-w-0">
                    <p className="font-medium">{med.drug_name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {[med.dose, med.route, med.frequency].filter(Boolean).join(" · ")} ·{" "}
                      {med.status}
                    </p>
                  </div>
                </div>
              </Row>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Recent results" meta={`${results.length}`}>
        {results.length === 0 ? (
          <p className="px-4 py-3 text-[11.5px] text-muted-foreground">No released results.</p>
        ) : (
          <ul className="divide-y divide-border">
            {results.map((result) => (
              <Row key={result.id}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate">{result.test_name}</span>
                  <span className="shrink-0 font-mono text-[11.5px] tnum">
                    {result.result_value || "—"} {result.result_unit || ""}
                  </span>
                </div>
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                  {result.result_flag || "reported"} ·{" "}
                  {formatDateTime(result.released_at || result.validated_at || result.resulted_at)}
                </p>
              </Row>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Last visit" meta={priorEncounters.length ? "history" : "first visit"}>
        {priorEncounters.length === 0 ? (
          <p className="flex items-center gap-1.5 px-4 py-3 text-[11.5px] text-muted-foreground">
            <Stethoscope className="h-3.5 w-3.5" strokeWidth={2} />
            No previous completed visit in this facility.
          </p>
        ) : (
          <div className="px-4 py-3">
            <p className="text-[12px] font-medium">
              {formatDateTime(priorEncounters[0].started_at)} ·{" "}
              {priorEncounters[0].clinician_name || "clinician"}
            </p>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
              {priorEncounters[0].chief_complaint || "No presenting complaint recorded."}
            </p>
          </div>
        )}
      </Panel>
    </div>
  );
}