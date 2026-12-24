import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteSmartPhrase, saveSmartPhrase } from "@/lib/hospital/clinical-record";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export default function SmartPhraseMenu({ phrases, onInsert, encounterId }) {
  const [manageOpen, setManageOpen] = useState(false);
  const [form, setForm] = useState({ trigger: "", text: "" });
  const queryClient = useQueryClient();
  const save = useAction(saveSmartPhrase);
  const remove = useAction(deleteSmartPhrase);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["hos", "consult", encounterId] });

  const saveMutation = useMutation({
    mutationFn: () => save({ data: form }),
    onSuccess: () => {
      invalidate();
      setForm({ trigger: "", text: "" });
      toast.success("Phrase saved");
    },
  });

  const removeMutation = useMutation({
    mutationFn: (phraseId) => remove({ data: { phraseId } }),
    onSuccess: () => {
      invalidate();
      toast.success("Phrase removed");
    },
  });

  return (
    <div className="flex items-center gap-1.5">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="ghost">
            Smart phrases
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-[280px]">
          <DropdownMenuLabel className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
            Insert into the last field you edited
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {phrases.length === 0 ? (
            <p className="px-2 py-2 text-[11.5px] text-muted-foreground">
              No phrases yet. Create one below.
            </p>
          ) : (
            phrases.map((phrase) => (
              <DropdownMenuItem
                key={phrase.id}
                onSelect={() => onInsert(phrase.text)}
                className="flex flex-col items-start gap-0.5"
              >
                <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-primary">
                  {phrase.trigger}
                </span>
                <span className="line-clamp-2 text-[11.5px] text-muted-foreground">
                  {phrase.text}
                </span>
              </DropdownMenuItem>
            ))
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setManageOpen(true)}>Manage phrases…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={manageOpen} onOpenChange={setManageOpen}>
        <DialogContent className="max-h-[90vh] max-w-[520px] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-heading text-[17px] tracking-[-0.02em]">
              Smart phrases
            </DialogTitle>
            <DialogDescription className="text-[12px] leading-relaxed text-muted-foreground">
              Your own snippets — a normal examination, a standard counselling line. They belong to
              you, not the facility.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {phrases.length > 0 && (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {phrases.map((phrase) => (
                  <li key={phrase.id} className="flex items-start gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-primary">
                        {phrase.trigger}
                      </p>
                      <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                        {phrase.text}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeMutation.mutate(phrase.id)}
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-[hsl(var(--critical))]"
                      aria-label="Delete phrase"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <Field label="Trigger">
              <input
                className={inputClass}
                value={form.trigger}
                onChange={(event) => setForm((p) => ({ ...p, trigger: event.target.value }))}
                placeholder="e.g. .normalexam"
              />
            </Field>
            <Field label="Text">
              <textarea
                rows={4}
                className={inputClass}
                value={form.text}
                onChange={(event) => setForm((p) => ({ ...p, text: event.target.value }))}
                placeholder="Chest clear. Heart sounds normal. Abdomen soft, non-tender."
              />
            </Field>
            <ErrorNote error={saveMutation.error || removeMutation.error} />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setManageOpen(false)}>
                Close
              </Button>
              <Button
                onClick={() => saveMutation.mutate()}
                disabled={
                  form.trigger.trim().length < 2 ||
                  form.text.trim().length < 1 ||
                  saveMutation.isPending
                }
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                {saveMutation.isPending ? "Saving…" : "Save phrase"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}