import { useState } from "react";
import PreregistrationDialog from "@/components/portal-desk/PreregistrationDialog";
import Button from "@/components/ui-kit/Button";
import Panel from "@/components/ui-kit/Panel";
import { formatDateTime } from "@/lib/hospital/format";
import { usePreregistrations } from "@/lib/portal/usePortal";

export default function Preregistrations() {
  const { data } = usePreregistrations();
  const [open, setOpen] = useState(null);
  if (!data?.items.length) return null;

  return (
    <Panel title="Pre-registered online" meta={String(data.items.length)}>
      <ul className="divide-y divide-border">
        {data.items.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-3 px-5 py-3 text-[13px]">
            <div>
              <p className="font-medium">
                {item.given_name} {item.family_name}
              </p>
              <p className="text-muted-foreground">
                Born {item.birth_date}, sent {formatDateTime(item.at)}
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => setOpen(item)}>
              Check ID
            </Button>
          </li>
        ))}
      </ul>
      {open && <PreregistrationDialog item={open} onClose={() => setOpen(null)} />}
    </Panel>
  );
}
