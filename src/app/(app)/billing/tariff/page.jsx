"use client";

import Link from "next/link";
import { ArrowLeft, Tag } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import TariffDialog from "@/components/billing/TariffDialog";
import { useTariff, useWorkspace } from "@/lib/hospital/queries";
import { formatMoney } from "@/lib/hospital/format";


function TariffPage() {
  const { data, isLoading, error } = useTariff();
  const { data: ws } = useWorkspace();
  const canEdit = new Set(ws?.permissions || []).has("tariff.edit");
  const items = data?.items || [];

  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <Link
        href="/billing"
        className="mb-4 inline-flex items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2} />
        Billing
      </Link>

      <PageHeader
        eyebrow="Finance"
        title="Price list"
        description="The facility's tariff. Invoice lines always take their price from here, so a bill cannot be priced by the browser."
        actions={
          canEdit ? (
            <TariffDialog
              trigger={
                <Button>
                  <Tag className="h-3.5 w-3.5" strokeWidth={2} />
                  Add item
                </Button>
              }
            />
          ) : null
        }
      />

      {error && (
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
      )}

      <Panel className="mt-6">
        {isLoading ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h-11 animate-pulse rounded-lg bg-muted" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <Empty
            title="The price list is empty"
            hint="Add a consultation fee first — it is the line every outpatient invoice starts with."
            icon={Tag}
          />
        ) : (
          <ul className="divide-y divide-border">
            {items.map((item) => (
              <li key={item.id} className="flex items-center gap-3 px-5 py-3">
                <span className="w-[90px] shrink-0 font-mono text-[10.5px] uppercase tracking-wide text-muted-foreground">
                  {item.code}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-foreground">{item.name}</p>
                  <p className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                    {item.category}
                    {item.is_active === false ? " · retired" : ""}
                    {item.note ? ` · ${item.note}` : ""}
                  </p>
                </div>
                <span className="w-24 shrink-0 text-right text-[12.5px] font-medium tnum">
                  {formatMoney(item.price_kobo)}
                </span>
                {canEdit && (
                  <TariffDialog
                    item={item}
                    trigger={
                      <Button size="sm" variant="ghost">
                        Edit
                      </Button>
                    }
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
        Retiring an item hides it from new invoices. Existing invoices keep the price they were
        raised at.
      </p>
    </div>
  );
}

export default TariffPage;
