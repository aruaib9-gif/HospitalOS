import { useEffect, useState } from "react";
import { Building2 } from "lucide-react";

const KEY = "hos.branch";

// The branch the clinician is working in. It decides where a new patient is
// registered and where a new encounter opens; lists still show every branch the
// person is assigned to.
export function useWorkingBranch(branches) {
  const [branchId, setBranchId] = useState("");

  useEffect(() => {
    if (!branches?.length) return;
    const saved = window.localStorage.getItem(KEY) || "";
    const valid = branches.some((b) => b.id === saved)
      ? saved
      : branches.find((b) => b.is_primary)?.id || branches[0].id;
    setBranchId(valid);
  }, [branches]);

  const select = (id) => {
    setBranchId(id);
    window.localStorage.setItem(KEY, id);
  };

  return { branchId, setBranch: select };
}

export default function BranchSwitcher({ branches, value, onChange }) {
  if (!branches?.length) return null;

  if (branches.length === 1) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
        <Building2 className="h-3.5 w-3.5" strokeWidth={1.75} />
        {branches[0].name}
      </span>
    );
  }

  return (
    <label className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2 py-1">
      <Building2 className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
      <span className="sr-only">Working branch</span>
      <select
        value={value || ""}
        onChange={(event) => onChange(event.target.value)}
        className="bg-transparent text-[12px] font-medium text-foreground focus:outline-none"
      >
        {branches.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
    </label>
  );
}