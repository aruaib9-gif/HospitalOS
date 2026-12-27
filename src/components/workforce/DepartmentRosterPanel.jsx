import { useState } from "react";
import Link from "next/link";
import Button from "@/components/ui-kit/Button";
import DepartmentRosterForm from "@/components/workforce/DepartmentRosterForm";

// Every department is listed here by itself. Only its roster needs are set here.
export default function DepartmentRosterPanel({ departments, staff }) {
  const [openId, setOpenId] = useState("");

  return (
    <div className="space-y-3 p-4">
      <p className="text-[12px] text-muted-foreground">
        {departments.length ? "Add or rename departments on the " : "No departments yet. Add the first one on the "}
        <Link href="/admin/departments" className="font-medium text-primary underline">
          Departments page
        </Link>
        .
      </p>
      {departments.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {departments.map((d) => (
            <li key={d.id} className="px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[12px] font-medium">{d.name}</span>
                <span className="font-mono text-[10.5px] text-muted-foreground">{d.code}</span>
                <span className="text-[11px] text-muted-foreground">
                  {d.unit_type || "other"} · {d.bed_capacity || 0} beds · {d.head_name ? `head: ${d.head_name}` : "no head set"}
                </span>
                {(d.required_certifications || []).map((c) => (
                  <span key={c} className="rounded-full bg-muted px-2 py-0.5 font-mono text-[9.5px] text-muted-foreground">
                    {c}
                  </span>
                ))}
                <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setOpenId(openId === d.id ? "" : d.id)}>
                  {openId === d.id ? "Close" : "Edit"}
                </Button>
              </div>
              {openId === d.id && <DepartmentRosterForm department={d} staff={staff} onDone={() => setOpenId("")} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
