"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import PackageForm from "@/components/billing/PackageForm";
import Button from "@/components/ui-kit/Button";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import { formatMoney } from "@/lib/hospital/format";
import { getCarePackages } from "@/lib/hospital/packages";

function PackagesPage() {
  const load = useAction(getCarePackages);
  const { data, error } = useQuery({ queryKey: ["hos", "care-packages"], queryFn: () => load() });
  const [editing, setEditing] = useState(null); // null, "new" or a package
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-5 py-8 lg:py-10">
      <PageHeader title="Packages" description="Care sold at one price, such as antenatal care. Add a package to a patient from the cashier." />
      <ErrorNote error={error} />
      {!data && !error && <div className="h-40 animate-pulse rounded-xl bg-muted" />}
      {data && editing && <PackageForm key={editing.id || "new"} pkg={editing === "new" ? null : editing} services={data.services} onClose={() => setEditing(null)} />}
      {data && !editing && (
        <Panel title="On the price list" action={<Button onClick={() => setEditing("new")}>New package</Button>}>
          {data.packages.length === 0 && <Empty title="No packages yet" />}
          <ul className="divide-y divide-border">
            {data.packages.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium">
                    {p.name}
                    {!p.is_active && <span className="font-normal text-muted-foreground">, not on sale</span>}
                  </p>
                  <p className="text-[12px] text-muted-foreground">
                    {p.items.map((i) => `${i.quantity} ${i.name}`).join(", ")}. {p.months} months
                  </p>
                </div>
                <span className="tnum text-[13px]">{formatMoney(p.price_kobo)}</span>
                <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
                  Edit
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

export default PackagesPage;
