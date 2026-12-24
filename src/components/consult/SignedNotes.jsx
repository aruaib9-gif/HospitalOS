import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { ChevronDown, ChevronRight, History, PenLine } from "lucide-react";
import { toast } from "sonner";
import { amendNote } from "@/lib/hospital/consultation";
import { formatDateTime } from "@/lib/hospital/format";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import SelectField from "@/components/ui/select-field";

function NoteBody({ note }) {
  const fields = note.template_snapshot?.sections || [];
  if (fields.length) {
    return (
      <dl className="space-y-1.5">
        {fields
          .filter((field) => String(note.sections?.[field.key] || "").trim())
          .map((field) => (
            <div key={field.key}>
              <dt className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                {field.label}
              </dt>
              <dd className="whitespace-pre-wrap text-[12px] leading-relaxed">
                {note.sections[field.key]}
              </dd>
            </div>
          ))}
        {note.free_text ? (
          <div>
            <dt className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
              Free text
            </dt>
            <dd className="whitespace-pre-wrap text-[12px] leading-relaxed">{note.free_text}</dd>
          </div>
        ) : null}
      </dl>
    );
  }
  return (
    <dl className="space-y-1.5">
      {[
        ["Subjective", note.subjective],
        ["Objective", note.objective],
        ["Assessment", note.assessment],
        ["Plan", note.plan],
      ]
        .filter(([, value]) => (value || "").trim())
        .map(([label, value]) => (
          <div key={label}>
            <dt className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
              {label}
            </dt>
            <dd className="whitespace-pre-wrap text-[12px] leading-relaxed">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

export default function SignedNotes({ data, encounterId }) {
  const [openId, setOpenId] = useState(null);
  const [versionViewId, setVersionViewId] = useState(null);
  const [amendTarget, setAmendTarget] = useState(null);
  const [reason, setReason] = useState("");
  const [draftSections, setDraftSections] = useState({});
  const [draftFreeText, setDraftFreeText] = useState("");
  const queryClient = useQueryClient();
  const amend = useAction(amendNote);

  const threads = data.noteThreads.filter((thread) =>
    thread.versions.some((v) => ["signed", "amended"].includes(v.status)),
  );

  const mutation = useMutation({
    mutationFn: () =>
      amend({
        data: {
          noteId: amendTarget.id,
          reason,
          sections: draftSections,
          freeText: draftFreeText,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "consult", encounterId] });
      queryClient.invalidateQueries({ queryKey: ["hos", "timeline"] });
      setAmendTarget(null);
      setReason("");
      toast.success("Amendment signed — the earlier version is preserved");
    },
  });

  const openAmend = (note) => {
    setAmendTarget(note);
    setReason("");
    setDraftSections(note.sections || {});
    setDraftFreeText(note.free_text || "");
  };

  if (threads.length === 0) return null;

  return (
    <Panel title="Signed notes" meta={`${threads.length} in this visit`}>
      <ul className="divide-y divide-border">
        {threads.map((thread) => {
          const note = thread.current;
          const open = openId === thread.rootId;
          const fields = note.template_snapshot?.sections || [];
          return (
            <li key={thread.rootId} className="px-5 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : thread.rootId)}
                  className="flex min-w-0 items-start gap-1.5 text-left"
                >
                  {open ? (
                    <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                  ) : (
                    <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                  )}
                  <span className="min-w-0">
                    <span className="block text-[12.5px] font-medium">
                      {note.template_name || note.note_type} note
                      {(note.version || 1) > 1 ? ` · v${note.version}` : ""}
                    </span>
                    <span className="block font-mono text-[9.5px] uppercase tracking-[0.12em] text-muted-foreground">
                      {note.author_name} · signed {formatDateTime(note.signed_at)}
                    </span>
                  </span>
                </button>
                <div className="flex shrink-0 items-center gap-2">
                  {thread.versions.length > 1 && (
                    <StatusPill tone="info">
                      <History className="h-3 w-3" strokeWidth={2.4} />
                      {thread.versions.length} versions
                    </StatusPill>
                  )}
                  <StatusPill tone={note.status === "amended" ? "primary" : "success"}>
                    {note.status}
                  </StatusPill>
                  {data.capabilities.amend &&
                    (note.author_id === data.me.id || data.me.role === "medical_director") && (
                      <Button size="sm" variant="ghost" onClick={() => openAmend(note)}>
                        <PenLine className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Amend
                      </Button>
                    )}
                </div>
              </div>

              {open && (
                <div className="mt-3 space-y-3 rounded-lg bg-muted/40 p-3">
                  <NoteBody note={note} />
                  {note.amendment_reason && (
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      <span className="font-mono uppercase tracking-[0.12em]">Reason: </span>
                      {note.amendment_reason}
                    </p>
                  )}
                  {thread.versions.length > 1 && (
                    <div className="border-t border-border pt-2">
                      <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                        Earlier versions
                      </p>
                      <ul className="mt-1 space-y-1">
                        {thread.versions
                          .filter((v) => v.id !== note.id)
                          .map((version) => (
                            <li key={version.id} className="flex items-center gap-2">
                              <span className="font-mono text-[10.5px]">v{version.version}</span>
                              <span className="text-[11px] text-muted-foreground">
                                {version.status} · {formatDateTime(version.signed_at)}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setVersionViewId(versionViewId === version.id ? null : version.id)
                                }
                                className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-primary underline"
                              >
                                view
                              </button>
                              {versionViewId === version.id && (
                                <div className="mt-1 w-full rounded bg-card p-2">
                                  <NoteBody note={version} />
                                </div>
                              )}
                            </li>
                          ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <Dialog open={!!amendTarget} onOpenChange={(open) => !open && setAmendTarget(null)}>
        <DialogContent className="max-h-[90vh] max-w-[640px] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-heading text-[17px] tracking-[-0.02em]">
              Amend signed note
            </DialogTitle>
            <DialogDescription className="text-[12px] leading-relaxed text-muted-foreground">
              The signed version is never overwritten. This creates the next version with your
              reason attached, and both stay in the record.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <Field label="Reason for amendment (required)">
              <input
                className={inputClass}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="e.g. corrected the recorded blood pressure"
              />
            </Field>

            {(amendTarget?.template_snapshot?.sections || []).map((field) => (
              <Field key={field.key} label={field.label}>
                {field.kind === "select" ? (
                  <SelectField
                    className={inputClass}
                    value={draftSections[field.key] || ""}
                    onChange={(event) =>
                      setDraftSections((prev) => ({ ...prev, [field.key]: event.target.value }))
                    }
                  >
                    <option value="">Not recorded</option>
                    {(field.options || []).map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </SelectField>
                ) : (
                  <textarea
                    rows={field.rows || 2}
                    className={inputClass}
                    value={draftSections[field.key] || ""}
                    onChange={(event) =>
                      setDraftSections((prev) => ({ ...prev, [field.key]: event.target.value }))
                    }
                  />
                )}
              </Field>
            ))}

            <Field label="Free text">
              <textarea
                rows={2}
                className={inputClass}
                value={draftFreeText}
                onChange={(event) => setDraftFreeText(event.target.value)}
              />
            </Field>

            <ErrorNote error={mutation.error} />

            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setAmendTarget(null)}>
                Cancel
              </Button>
              <Button
                onClick={() => mutation.mutate()}
                disabled={reason.trim().length < 10 || mutation.isPending}
              >
                {mutation.isPending ? "Saving…" : "Sign amendment"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}