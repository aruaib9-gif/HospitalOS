import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { CheckCircle2, CloudOff, FileText, Lock, PenLine, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { discardDraft, saveDraft, signNote } from "@/lib/hospital/consultation";
import { setEncounterStatus } from "@/lib/hospital/encounters";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import SmartPhraseMenu from "@/components/consult/SmartPhraseMenu";
import SelectField from "@/components/ui/select-field";

const AUTOSAVE_MS = 10_000;

const mirrorKey = (encounterId, noteId, code) =>
  `hos_note_${encounterId}_${noteId || code || "new"}`;

export default function NoteEditor({ data, encounterId }) {
  const queryClient = useQueryClient();
  const save = useAction(saveDraft);
  const sign = useAction(signNote);
  const discard = useAction(discardDraft);
  const complete = useAction(setEncounterStatus);

  const draft = useMemo(
    () =>
      data.noteThreads
        .map((thread) => thread.draft)
        .find((note) => note && note.author_id === data.me.id) || null,
    [data.noteThreads, data.me.id],
  );

  const [templateCode, setTemplateCode] = useState(
    draft?.template_code || data.templates[0]?.code || "",
  );
  const [noteId, setNoteId] = useState(draft?.id || null);
  const [sections, setSections] = useState(draft?.sections || {});
  const [freeText, setFreeText] = useState(draft?.free_text || "");
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState(draft?.saved_at || null);
  const [restored, setRestored] = useState(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [discardReason, setDiscardReason] = useState("");
  const [focusKey, setFocusKey] = useState(null);
  const inputs = useRef({});

  const template =
    data.templates.find((t) => t.code === (draft?.template_code || templateCode)) ||
    data.templates[0];
  const fields = draft?.template_snapshot?.sections?.length
    ? draft.template_snapshot.sections
    : template?.sections || [];

  // Restore what this browser had if it is newer than the server's copy — the
  // browser can die between autosaves, and the doctor should not lose the text.
  useEffect(() => {
    const key = mirrorKey(encounterId, noteId, templateCode);
    let mirror = null;
    try {
      mirror = JSON.parse(localStorage.getItem(key) || "null");
    } catch {
      mirror = null;
    }
    if (!mirror?.at) return;
    const serverAt = draft?.saved_at ? new Date(draft.saved_at).getTime() : 0;
    if (new Date(mirror.at).getTime() > serverAt && (mirror.sections || mirror.freeText)) {
      setSections(mirror.sections || {});
      setFreeText(mirror.freeText || "");
      setRestored(mirror.at);
      setDirty(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["hos", "consult", encounterId] });
    queryClient.invalidateQueries({ queryKey: ["hos", "board"] });
    queryClient.invalidateQueries({ queryKey: ["hos", "queue"] });
    queryClient.invalidateQueries({ queryKey: ["hos", "tasks"] });
  };

  const saveMutation = useMutation({
    mutationFn: () =>
      save({
        data: {
          encounterId,
          noteId: noteId || undefined,
          noteType: data.me.role === "nurse" ? "nursing" : "consultation",
          templateCode,
          sections,
          freeText,
          clientRef: noteId || "",
        },
      }),
    onSuccess: (note) => {
      setNoteId(note.id);
      setSavedAt(note.saved_at || new Date().toISOString());
      setDirty(false);
      try {
        localStorage.removeItem(mirrorKey(encounterId, note.id, templateCode));
      } catch {
        /* storage unavailable */
      }
      invalidate();
    },
  });

  const signMutation = useMutation({
    mutationFn: async ({ finish }) => {
      if (!noteId) throw new Error("Save the draft before signing.");
      const signed = await sign({ data: { noteId } });
      if (finish) await complete({ data: { encounterId, status: "completed" } });
      return signed;
    },
    onSuccess: (_, variables) => {
      invalidate();
      toast.success(variables.finish ? "Note signed and visit finished" : "Note signed");
    },
  });

  const discardMutation = useMutation({
    mutationFn: () => discard({ data: { noteId, reason: discardReason } }),
    onSuccess: () => {
      invalidate();
      setConfirmDiscard(false);
      setNoteId(null);
      setSections({});
      setFreeText("");
      toast.success("Draft discarded");
    },
  });

  // Autosave every 10 seconds while there is something unsaved. The ref keeps
  // the interval alive while the doctor types — a re-render must not restart it.
  const saveRef = useRef(saveMutation.mutate);
  saveRef.current = saveMutation.mutate;
  useEffect(() => {
    const timer = setInterval(() => {
      if (dirty && data.capabilities.draft) saveRef.current();
    }, AUTOSAVE_MS);
    return () => clearInterval(timer);
  }, [dirty, data.capabilities.draft]);

  const writeMirror = (nextSections, nextFreeText) => {
    try {
      localStorage.setItem(
        mirrorKey(encounterId, noteId, templateCode),
        JSON.stringify({ sections: nextSections, freeText: nextFreeText, at: new Date().toISOString() }),
      );
    } catch {
      /* storage unavailable */
    }
  };

  const update = (key, value) => {
    const next = { ...sections, [key]: value };
    setSections(next);
    setDirty(true);
    writeMirror(next, freeText);
  };

  const onKeyDown = (event) => {
    if (!event.altKey) return;
    if (event.key === "s") {
      event.preventDefault();
      if (dirty) saveMutation.mutate();
      return;
    }
    const index = Number(event.key);
    if (Number.isFinite(index) && index >= 1 && index <= 9) {
      const field = fields[index - 1];
      if (field) {
        event.preventDefault();
        inputs.current[field.key]?.focus();
      }
    }
  };

  const closed = ["completed", "cancelled"].includes(data.encounter.status);
  const signedForVisit = data.noteThreads.some((t) =>
    t.versions.some((v) => v.author_id === data.me.id && ["signed", "amended"].includes(v.status)),
  );
  const showEditor = data.capabilities.draft && !closed && !signedForVisit;

  return (
    <Panel
      title="Consultation note"
      meta={draft ? (dirty ? "unsaved changes" : "draft saved") : "new note"}
      action={
        <div className="flex items-center gap-1.5">
          {data.templates.length > 1 && !draft && (
            <SelectField
              value={templateCode}
              onChange={(event) => setTemplateCode(event.target.value)}
              className="h-8 rounded-lg border border-input bg-card px-2 text-[11.5px]"
              aria-label="Note template"
            >
              {data.templates.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.name}
                </option>
              ))}
            </SelectField>
          )}
          <SmartPhraseMenu
            phrases={data.phrases}
            encounterId={encounterId}
            onInsert={(text) => {
              const key = focusKey || fields[fields.length - 1]?.key;
              if (!key) return;
              update(key, `${sections[key] ? `${sections[key]}\n` : ""}${text}`);
            }}
          />
        </div>
      }
    >
      {!data.capabilities.draft && (
        <p className="px-5 py-4 text-[12px] text-muted-foreground">
          Your role can read this record but not write to it.
        </p>
      )}

      {!data.capabilities.sign && data.capabilities.draft && (
        <p className="mx-5 mt-4 rounded-lg border border-[hsl(var(--warning))]/30 bg-[hsl(var(--warning))]/[0.07] px-3 py-2 text-[11.5px] leading-relaxed text-[hsl(var(--warning))]">
          {data.licence.message}
        </p>
      )}

      {restored && (
        <p className="mx-5 mt-4 flex items-center gap-1.5 rounded-lg bg-muted px-3 py-2 text-[11.5px] text-muted-foreground">
          <CloudOff className="h-3.5 w-3.5" strokeWidth={2} />
          Restored the text this device had at {new Date(restored).toLocaleTimeString("en-NG")} —
          it had not reached the server.
        </p>
      )}

      {showEditor && (
        <div className="space-y-3 px-5 py-4" onKeyDown={onKeyDown}>
          <div className="flex items-center justify-between gap-2">
            <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              {template?.name} · v{draft?.template_version || template?.version || 1}
            </p>
            <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
              Alt+1…9 jump · Alt+S save
            </p>
          </div>

          {fields.map((field, index) => (
            <Field key={field.key} label={`${index + 1}. ${field.label}`}>
              {field.kind === "select" ? (
                <SelectField
                  ref={(node) => {
                    inputs.current[field.key] = node;
                  }}
                  className={inputClass}
                  value={sections[field.key] || ""}
                  onFocus={() => setFocusKey(field.key)}
                  onChange={(event) => update(field.key, event.target.value)}
                >
                  <option value="">Not recorded</option>
                  {(field.options || []).map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </SelectField>
              ) : field.kind === "text" ? (
                <input
                  ref={(node) => {
                    inputs.current[field.key] = node;
                  }}
                  className={inputClass}
                  value={sections[field.key] || ""}
                  onFocus={() => setFocusKey(field.key)}
                  onChange={(event) => update(field.key, event.target.value)}
                />
              ) : (
                <textarea
                  ref={(node) => {
                    inputs.current[field.key] = node;
                  }}
                  rows={field.rows || 2}
                  className={inputClass}
                  value={sections[field.key] || ""}
                  onFocus={() => setFocusKey(field.key)}
                  onChange={(event) => update(field.key, event.target.value)}
                />
              )}
            </Field>
          ))}

          <Field label="Anything else (free text)">
            <textarea
              rows={3}
              className={inputClass}
              value={freeText}
              onFocus={() => setFocusKey(null)}
              onChange={(event) => {
                setFreeText(event.target.value);
                setDirty(true);
                writeMirror(sections, event.target.value);
              }}
            />
          </Field>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-border px-5 py-3">
        {showEditor && (
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
            >
              <PenLine className="h-3.5 w-3.5" strokeWidth={1.75} />
              {saveMutation.isPending ? "Saving…" : "Save now"}
            </Button>
            <Button
              size="sm"
              onClick={() => signMutation.mutate({ finish: false })}
              disabled={!noteId || signMutation.isPending || !data.capabilities.sign}
            >
              <Lock className="h-3.5 w-3.5" strokeWidth={1.75} />
              Sign note
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => signMutation.mutate({ finish: true })}
              disabled={!noteId || signMutation.isPending || !data.capabilities.sign}
            >
              <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              Sign &amp; finish visit
            </Button>
            {noteId && (
              <button
                type="button"
                onClick={() => setConfirmDiscard((v) => !v)}
                className="ml-auto inline-flex items-center gap-1 font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground hover:text-[hsl(var(--critical))]"
              >
                <Trash2 className="h-3 w-3" strokeWidth={2} />
                Discard draft
              </button>
            )}
            <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
              {savedAt ? `saved ${new Date(savedAt).toLocaleTimeString("en-NG")}` : "not saved yet"}
            </span>
          </>
        )}

        {!showEditor && (
          <p className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
            <FileText className="h-3.5 w-3.5" strokeWidth={2} />
            {closed
              ? "This visit is closed. Signed notes stay in the record below."
              : "Your note for this visit is signed. Use an amendment to change it."}
          </p>
        )}
      </div>

      {confirmDiscard && (
        <div className="border-t border-border px-5 py-3">
          <Field label="Why are you discarding this draft?">
            <input
              className={inputClass}
              value={discardReason}
              onChange={(event) => setDiscardReason(event.target.value)}
              placeholder="Optional, but it is kept in the audit trail"
            />
          </Field>
          <div className="mt-2 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setConfirmDiscard(false)}>
              Keep it
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => discardMutation.mutate()}
              disabled={discardMutation.isPending}
            >
              Discard
            </Button>
          </div>
        </div>
      )}

      <div className="space-y-2 px-5 pb-4">
        <ErrorNote error={saveMutation.error || signMutation.error || discardMutation.error} />
      </div>
    </Panel>
  );
}