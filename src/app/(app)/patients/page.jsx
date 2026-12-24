"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Search, UserPlus } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import RegisterPatientDialog from "@/components/patient/RegisterPatientDialog";
import { inputClass } from "@/components/ui-kit/Field";
import { usePatients } from "@/lib/hospital/queries";
import { ageFrom, formatDateTime } from "@/lib/hospital/format";


function PatientRegistry() {
  const [term, setTerm] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    const id = setTimeout(() => setQuery(term.trim()), 300);
    return () => clearTimeout(id);
  }, [term]);

  const { data, isLoading, error } = usePatients(query || undefined);
  const rows = data?.items || [];

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Medical records"
        title="Patient registry"
        description={`${data?.total ?? 0} patients registered at this facility. Searches are tenant-scoped and every chart opened is audited.`}
        actions={
          <RegisterPatientDialog
            trigger={
              <Button>
                <UserPlus className="h-3.5 w-3.5" strokeWidth={2} />
                Register patient
              </Button>
            }
          />
        }
      />

      <div className="relative mt-6">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" strokeWidth={1.75} />
        <input
          className={`${inputClass} pl-9`}
          placeholder="Search by name, MRN or phone"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          aria-label="Search patients"
        />
      </div>

      {error && (
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
      )}

      <Panel className="mt-4">
        {isLoading ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h-11 animate-pulse rounded-lg bg-muted" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <Empty
            title="No matching patients"
            hint="Register the patient to issue a medical record number."
            icon={UserPlus}
          />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/patients/${p.id}`}
                  className="flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-muted/60"
                >
                  <span className="w-[132px] shrink-0 font-mono text-[10.5px] uppercase tracking-wide text-muted-foreground">
                    {p.mrn}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-[13.5px] font-medium text-foreground">
                      {p.given_name} {p.family_name}
                      {p.restricted && (
                        <span className="rounded-full bg-[hsl(var(--critical))]/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide text-[hsl(var(--critical))]">
                          restricted
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-wide text-muted-foreground">
                      {ageFrom(p.birth_date) ?? "—"} yrs · {p.sex || "unknown"} · {p.phone || "no phone"}
                    </p>
                  </div>
                  <div className="hidden w-[110px] shrink-0 sm:block">
                    <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                      {(p.payer_type || "self_pay").replace(/_/g, " ")}
                    </p>
                  </div>
                  <span className="hidden w-[150px] shrink-0 text-right font-mono text-[10.5px] text-muted-foreground tnum md:block">
                    {formatDateTime(p.created_date)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

export default PatientRegistry;
