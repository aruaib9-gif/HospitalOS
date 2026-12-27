import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import CoverForm from "@/components/cashier/CoverForm";
import SellPackageForm from "@/components/cashier/SellPackageForm";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Panel from "@/components/ui-kit/Panel";
import { formatMoney } from "@/lib/hospital/format";
import { billInstalment, endPackage, getPatientPackages, recordPackageUse } from "@/lib/hospital/packages";

function usePackageAction(serverFn, done) {
  const fn = useAction(serverFn);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data) => fn({ data }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos"] });
      toast.success(done);
    },
  });
}

function PackageRow({ pkg, canChange }) {
  const [ending, setEnding] = useState(false);
  const use = usePackageAction(recordPackageUse, "Recorded on the package");
  const bill = usePackageAction(billInstalment, "Bill made. Take the payment under Invoices");
  const end = usePackageAction(endPackage, "Package ended");
  const next = pkg.planned[0];
  return (
    <li className="space-y-3 px-5 py-4">
      <p className="text-[13px] font-medium">
        {pkg.name} <span className="font-normal text-muted-foreground">valid until {pkg.valid_to}</span>
      </p>
      <ul className="space-y-1.5">
        {pkg.items.map((item) => (
          <li key={item.code} className="flex flex-wrap items-center justify-between gap-3 text-[12.5px]">
            <span>{item.name}</span>
            <span className="flex items-center gap-3">
              <span className="tnum text-muted-foreground">
                {item.used} used, {item.remaining} left
              </span>
              {canChange && (
                <Button size="sm" variant="outline" disabled={use.isPending || item.remaining < 1} onClick={() => use.mutate({ packageId: pkg.id, code: item.code })}>
                  Use one
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {next && (
        <p className="flex flex-wrap items-center justify-between gap-3 text-[12.5px]">
          <span>
            Next instalment {formatMoney(next.amount_kobo)}, due {next.due_date}. {pkg.planned.length} not billed yet
          </span>
          {canChange && (
            <Button size="sm" variant="outline" disabled={bill.isPending} onClick={() => bill.mutate({ instalmentId: next.id })}>
              Bill it now
            </Button>
          )}
        </p>
      )}
      {canChange && !ending && (
        <Button size="sm" variant="ghost" onClick={() => setEnding(true)}>
          End package
        </Button>
      )}
      {ending && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted px-3 py-2 text-[12.5px]">
          <span className="flex-1">End it? Services will be charged again and later instalments are cancelled. Money already paid is not refunded.</span>
          <Button size="sm" variant="danger" disabled={end.isPending} onClick={() => end.mutate({ packageId: pkg.id })}>
            End package
          </Button>
          <Button size="sm" variant="outline" onClick={() => setEnding(false)}>
            Keep it
          </Button>
        </div>
      )}
      <ErrorNote error={use.error || bill.error || end.error} />
    </li>
  );
}

export default function CashierPackages({ patientId, canChange }) {
  const load = useAction(getPatientPackages);
  const { data, error } = useQuery({ queryKey: ["hos", "packages", patientId], queryFn: () => load({ data: { patientId } }) });
  if (error) return <ErrorNote error={error} />;
  if (!data) return <div className="h-24 animate-pulse rounded-xl bg-muted" />;
  if (!data.packages.length && !data.on_sale.length && !data.covered) return null;
  return (
    <>
      {(data.packages.length > 0 || data.on_sale.length > 0) && (
        <Panel title="Packages">
          <ul className="divide-y divide-border">
            {data.packages.map((pkg) => (
              <PackageRow key={pkg.id} pkg={pkg} canChange={canChange} />
            ))}
          </ul>
          {canChange && data.on_sale.length > 0 && <SellPackageForm patientId={patientId} onSale={data.on_sale} />}
        </Panel>
      )}
      {data.covered && canChange && <CoverForm key={data.cover?.updated_date || "new"} patientId={patientId} cover={data.cover} />}
    </>
  );
}
