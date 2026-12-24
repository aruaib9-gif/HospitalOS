"use client";

import { useMemo, useState } from "react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { cn } from "@/lib/utils";
import CredentialTable from "@/components/workforce/CredentialTable";
import LicenceDialog from "@/components/workforce/LicenceDialog";
import { useCredentialingDashboard } from "@/lib/hospital/workforceQueries";


const FILTERS = [
  { key: "attention", label: "Needs attention" },
  { key: "all", label: "Everyone" },
  { key: "expiring", label: "Expiring" },
  { key: "expired", label: "Expired" },
  { key: "missing", label: "No licence" },
];

function CredentialsPage() {
  const { data, isLoading, error } = useCredentialingDashboard();
  const [filter, setFilter] = useState("attention");
  const [editing, setEditing] = useState(null);

  const rows = useMemo(() => {
    const all = data?.rows || [];
    if (filter === "all") return all;
    if (filter === "attention") return all.filter((r) => r.alert);
    if (filter === "expiring") return all.filter((r) => ["expiring", "grace"].includes(r.state));
    if (filter === "expired") return all.filter((r) => ["expired", "suspended"].includes(r.state));
    if (filter === "missing") return all.filter((r) => r.state === "missing");
    return all;
  }, [data, filter]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Credentialing"
        title="Licences & certificates"
        description="One record per professional licence. An expired or unverified licence stops clinical signing and blocks rostering, so this list is the facility's early warning."
      />

      {data && (
        <div className="flex flex-wrap items-center gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={cn(
                "rounded-full border px-3 py-1 text-[11.5px] font-medium transition-colors",
                filter === f.key
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground hover:bg-muted",
              )}
            >
              {f.label}
            </button>
          ))}
          <span className="ml-auto font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">
            {data.setting.licence_enforcement === "block" ? "Block on expiry" : "Warn, then override"} · grace {data.setting.licence_grace_days} d
          </span>
        </div>
      )}

      <Panel>
        <ErrorNote error={error} />
        {isLoading ? (
          <p className="px-5 py-8 text-center text-[12px] text-muted-foreground">Loading credentials…</p>
        ) : rows.length === 0 ? (
          <Empty title="Nothing in this list" hint="Switch the filter, or add a licence from the Everyone view." />
        ) : (
          <CredentialTable
            rows={rows}
            canManage={!!data?.canManage}
            onAddLicence={(row) => setEditing(row)}
          />
        )}
      </Panel>

      {editing && (
        <LicenceDialog
          staffId={editing.staffId}
          staffName={editing.staffName}
          licenceId={editing.licenceId}
          defaults={editing.defaults}
          bodies={data?.bodies || []}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Credentials — HospitalOS</title>
      <CredentialsPage />
    </>
  );
}
