import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { saveTemplate } from "@/lib/hospital/clinical-record";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import SelectField from "@/components/ui/select-field";

function TemplateForm({ template, savedId }) {
  const [name, setName] = useState(template.name);
  const [specialty, setSpecialty] = useState(template.specialty || "");
  const [fields, setFields] = useState(template.sections || []);
  const queryClient = useQueryClient();
  const save = useAction(saveTemplate);

  const mutation = useMutation({
    mutationFn: () =>
      save({
        data: {
          templateId: savedId,
          code: template.code,
          name,
          specialty,
          sections: fields,
        },
      }),
    onSuccess: (row) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "templates"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "consult"] });
      toast.success(`Saved at version ${row.version}`);
    },
  });

  const updateField = (index, patch) =>
    setFields((prev) => prev.map((field, i) => (i === index ? { ...field, ...patch } : field)));

  const addField = () =>
    setFields((prev) => [
      ...prev,
      { key: `field_${prev.length + 1}`, label: "New field", kind: "textarea", rows: 2 },
    ]);

  return (
    <div>
      <div className="grid gap-3 px-5 py-4 sm:grid-cols-2">
        <Field label="Template name">
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Specialty">
          <input
            className={inputClass}
            value={specialty}
            onChange={(e) => setSpecialty(e.target.value)}
            placeholder="e.g. General practice"
          />
        </Field>
      </div>

      <ul className="divide-y divide-border border-t border-border">
        {fields.map((field, index) => (
          <li key={`${field.key}-${index}`} className="space-y-2 px-5 py-3">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                {index + 1}
              </span>
              <input
                className={`${inputClass} flex-1`}
                value={field.label}
                onChange={(e) => updateField(index, { label: e.target.value })}
                aria-label="Field label"
              />
              <SelectField
                className="h-[34px] rounded-lg border border-input bg-card px-2 text-[11.5px]"
                value={field.kind}
                onChange={(e) => updateField(index, { kind: e.target.value })}
                aria-label="Field kind"
              >
                <option value="text">Short text</option>
                <option value="textarea">Long text</option>
                <option value="select">Choice list</option>
              </SelectField>
              <button
                type="button"
                onClick={() => setFields((prev) => prev.filter((_, i) => i !== index))}
                className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-[hsl(var(--critical))]"
                aria-label="Remove field"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
            </div>

            <div className="grid gap-2 pl-6 sm:grid-cols-[160px_1fr]">
              <input
                className={`${inputClass} font-mono text-[11px]`}
                value={field.key}
                onChange={(e) =>
                  updateField(index, {
                    key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"),
                  })
                }
                aria-label="Field key"
              />
              {field.kind === "select" ? (
                <input
                  className={inputClass}
                  value={(field.options || []).join(", ")}
                  onChange={(e) =>
                    updateField(index, {
                      options: e.target.value
                        .split(",")
                        .map((option) => option.trim())
                        .filter(Boolean),
                    })
                  }
                  placeholder="Options, comma separated"
                  aria-label="Options"
                />
              ) : field.kind === "textarea" ? (
                <input
                  type="number"
                  min={1}
                  max={12}
                  className={inputClass}
                  value={field.rows || 2}
                  onChange={(e) => updateField(index, { rows: Number(e.target.value) })}
                  aria-label="Rows"
                />
              ) : (
                <span className="self-center text-[11px] text-muted-foreground">
                  Single line
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-2 border-t border-border px-5 py-3">
        <Button size="sm" variant="outline" onClick={addField}>
          <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          Add field
        </Button>
        <Button
          size="sm"
          className="ml-auto"
          onClick={() => mutation.mutate()}
          disabled={mutation.isPending || !name.trim()}
        >
          {mutation.isPending ? "Saving…" : "Save template"}
        </Button>
      </div>

      <div className="px-5 pb-4">
        <p className="text-[10.5px] leading-relaxed text-muted-foreground">
          Saving creates a new template version. Notes already signed keep the fields they were
          written with, so nothing an old note contains is ever lost or re-labelled.
        </p>
        <div className="mt-2">
          <ErrorNote error={mutation.error} />
        </div>
      </div>
    </div>
  );
}

export default function TemplateEditor({ templates, saved }) {
  const [code, setCode] = useState(templates[0]?.code || "");
  const template = templates.find((t) => t.code === code) || templates[0];
  const savedRow = saved.find((row) => row.code === template?.code);

  if (!template) return null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {templates.map((entry) => (
          <button
            key={entry.code}
            type="button"
            onClick={() => setCode(entry.code)}
            className={`rounded-lg border px-3 py-1.5 text-[12px] transition-colors ${
              entry.code === template.code
                ? "border-primary bg-primary/10 font-medium text-primary"
                : "border-border text-muted-foreground hover:bg-muted"
            }`}
          >
            {entry.name}
          </button>
        ))}
      </div>

      <Panel
        title={template.name}
        meta={`v${savedRow?.version || template.version || 1} · ${template.sections.length} fields`}
      >
        <TemplateForm
          key={template.code}
          template={template}
          savedId={savedRow?.id}
        />
      </Panel>
    </div>
  );
}