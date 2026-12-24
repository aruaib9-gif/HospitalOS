import Link from "next/link";
import StatusPill from "@/components/ui-kit/StatusPill";
import Button from "@/components/ui-kit/Button";

export default function CredentialTable({ rows = [], canManage = false, onAddLicence }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse text-left">
        <thead>
          <tr className="border-b border-border">
            {["Staff", "Role", "Regulator", "Licence", "Expires", "State", ""].map((h) => (
              <th
                key={h}
                className="px-4 py-2 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b border-border/60 last:border-0 hover:bg-muted/40">
              <td className="px-4 py-2.5">
                <Link
                  href={`/workforce/credentials/${row.id}`}
                  className="text-[12.5px] font-medium text-foreground hover:text-primary hover:underline"
                >
                  {row.full_name}
                </Link>
                <p className="text-[11px] text-muted-foreground">{row.unit_name || row.grade || "—"}</p>
              </td>
              <td className="px-4 py-2.5 text-[12px] text-muted-foreground">{row.role_name}</td>
              <td className="px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
                {row.body_code || "—"}
              </td>
              <td className="px-4 py-2.5 font-mono text-[11px]">{row.licence_number || "—"}</td>
              <td className="px-4 py-2.5 font-mono text-[11px]">{row.expiry_date || "—"}</td>
              <td className="px-4 py-2.5">
                <StatusPill tone={row.tone}>{row.state_label}</StatusPill>
              </td>
              <td className="px-4 py-2.5 text-right">
                {canManage && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      onAddLicence({
                        staffId: row.id,
                        staffName: row.full_name,
                        licenceId: row.licence_id || "",
                        defaults: {
                          bodyCode: row.body_code || "",
                          licenceNumber: row.licence_number || "",
                          expiryDate: row.expiry_date || "",
                        },
                      })
                    }
                  >
                    {row.licence_number ? "Update" : "Add licence"}
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}