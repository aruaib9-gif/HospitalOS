import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { Lock, LockOpen, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { closeTill, openTill, signOffTill } from "@/lib/hospital/cashier";
import { formatDateTime, formatMoney } from "@/lib/hospital/format";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";

const toKobo = (value) => Math.round((Number(value) || 0) * 100);

export default function TillPanel({ till, today, policy, tills = [], permissions }) {
  const queryClient = useQueryClient();
  const [float, setFloat] = useState("");
  const [counted, setCounted] = useState("");
  const [notes, setNotes] = useState("");

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["hos", "cashier"] });
    queryClient.invalidateQueries({ queryKey: ["hos", "finance"] });
  };

  const openFn = useAction(openTill);
  const closeFn = useAction(closeTill);
  const signFn = useAction(signOffTill);

  const openMutation = useMutation({
    mutationFn: () => openFn({ data: { floatKobo: toKobo(float) } }),
    onSuccess: () => {
      toast.success("Till opened");
      setFloat("");
      refresh();
    },
  });

  const closeMutation = useMutation({
    mutationFn: () => closeFn({ data: { countedCashKobo: toKobo(counted), notes } }),
    onSuccess: (result) => {
      const variance = Number(result.variance_kobo) || 0;
      toast.success(
        variance === 0
          ? "Till balanced and closed"
          : `Till closed with a ${variance > 0 ? "surplus" : "shortage"} of ${formatMoney(Math.abs(variance))}`,
      );
      setCounted("");
      setNotes("");
      refresh();
    },
  });

  const signMutation = useMutation({
    mutationFn: (tillId) => signFn({ data: { tillId } }),
    onSuccess: () => {
      toast.success("Variance signed off");
      refresh();
    },
  });

  const closedNeedingSignOff = (tills || []).filter((t) => t.needs_sign_off);

  return (
    <Panel title="Cash till" meta={till ? "open" : "closed"}>
      <div className="space-y-4 p-5">
        {till ? (
          <>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <div>
                <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                  Opened
                </p>
                <p className="text-[12.5px]">{formatDateTime(till.opened_at)}</p>
              </div>
              <div>
                <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                  Float
                </p>
                <p className="text-[12.5px] tnum">{formatMoney(till.opening_float_kobo)}</p>
              </div>
              <div>
                <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                  Cash in today
                </p>
                <p className="text-[12.5px] tnum">{formatMoney(today?.cash_kobo || 0)}</p>
              </div>
              <div>
                <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                  Refunds out
                </p>
                <p className="text-[12.5px] tnum">{formatMoney(today?.refunds_kobo || 0)}</p>
              </div>
            </div>

            <form
              className="flex flex-wrap items-end gap-3 border-t border-border pt-4"
              onSubmit={(event) => {
                event.preventDefault();
                closeMutation.mutate();
              }}
            >
              <Field label="Counted cash" className="w-[170px]" hint="Notes and coins in the drawer.">
                <input
                  required
                  inputMode="decimal"
                  className={inputClass}
                  value={counted}
                  onChange={(event) => setCounted(event.target.value)}
                  placeholder="0.00"
                />
              </Field>
              <Field label="Note" className="min-w-[220px] flex-1">
                <input
                  className={inputClass}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="e.g. handover to night shift"
                />
              </Field>
              <Button type="submit" variant="outline" disabled={closeMutation.isPending}>
                <Lock className="h-3.5 w-3.5" strokeWidth={2} />
                {closeMutation.isPending ? "Closing…" : "Close till"}
              </Button>
            </form>
            <ErrorNote error={closeMutation.error} />
          </>
        ) : (
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              openMutation.mutate();
            }}
          >
            <Field
              label="Opening float"
              className="w-[170px]"
              hint="Cash already in the drawer at the start of the shift."
            >
              <input
                required
                inputMode="decimal"
                className={inputClass}
                value={float}
                onChange={(event) => setFloat(event.target.value)}
                placeholder="0.00"
              />
            </Field>
            <Button type="submit" disabled={openMutation.isPending}>
              <LockOpen className="h-3.5 w-3.5" strokeWidth={2} />
              {openMutation.isPending ? "Opening…" : "Open till"}
            </Button>
            <ErrorNote error={openMutation.error} />
          </form>
        )}

        {closedNeedingSignOff.length > 0 && (
          <div className="space-y-2 border-t border-border pt-4">
            <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              Closed tills awaiting a supervisor
            </p>
            {closedNeedingSignOff.map((t) => (
              <div
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-[12px] font-medium">
                    {t.cashier_name} · {formatDateTime(t.closed_at)}
                  </p>
                  <p className="font-mono text-[10px] text-muted-foreground tnum">
                    counted {formatMoney(t.counted_cash_kobo)} · expected{" "}
                    {formatMoney(t.expected_cash_kobo)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill tone={Number(t.variance_kobo) === 0 ? "success" : "danger"}>
                    {Number(t.variance_kobo) === 0
                      ? "balanced"
                      : `${Number(t.variance_kobo) < 0 ? "short" : "over"} ${formatMoney(Math.abs(t.variance_kobo))}`}
                  </StatusPill>
                  {permissions?.has("till.supervise") && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={signMutation.isPending}
                      onClick={() => signMutation.mutate(t.id)}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" strokeWidth={2} />
                      Sign off
                    </Button>
                  )}
                </div>
              </div>
            ))}
            <ErrorNote error={signMutation.error} />
          </div>
        )}

        {Number(policy?.variance_tolerance_kobo) === 0 && (
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Any difference between counted and expected cash needs a supervisor's sign-off, and never
            by the cashier whose till it is.
          </p>
        )}
      </div>
    </Panel>
  );
}