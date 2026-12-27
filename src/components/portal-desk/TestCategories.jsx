import Panel from "@/components/ui-kit/Panel";
import { inputClass } from "@/components/ui-kit/Field";
import { CATEGORIES } from "@/lib/portal/releaseCore";
import SelectField from "@/components/ui/select-field";

export default function TestCategories({ tests, value, onChange }) {
  return (
    <Panel title="Each test">
      <p className="border-b border-border px-5 py-3 text-[13px] text-muted-foreground">
        Automatic applies only to a fully normal result. Abnormal and critical results, and reports that mention possible cancer, always wait for a clinician.
      </p>
      <ul className="divide-y divide-border">
        {tests.map((test) => (
          <li key={test.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-2.5 text-[13px]">
            <span>
              {test.name}
              {test.sensitive && value[test.key] === "auto" && <span className="block text-[12px] text-[hsl(var(--warning))]">Sensitive test. A patient may read this alone.</span>}
            </span>
            <SelectField aria-label={`Release of ${test.name}`} className={`${inputClass} sm:!w-56`} value={value[test.key]} onChange={(e) => onChange({ ...value, [test.key]: e.target.value })}>
              {Object.entries(CATEGORIES)
                .filter(([key]) => key !== "auto" || !test.locked)
                .map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
            </SelectField>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
