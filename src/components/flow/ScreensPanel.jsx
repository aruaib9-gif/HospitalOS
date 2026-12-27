import { useState } from "react";
import { MonitorPlay, Plus } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import Button from "@/components/ui-kit/Button";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import Panel from "@/components/ui-kit/Panel";
import CheckGroup from "@/components/flow/CheckGroup";
import { deleteScreen, saveScreen } from "@/lib/hospital/flowAdmin";
import { useFlowAction } from "@/lib/hospital/flowQueries";
import SelectField from "@/components/ui/select-field";

function ScreenDialog({ screen, setup, onClose }) {
  const [name, setName] = useState(screen?.name || "");
  const [branch, setBranch] = useState(screen?.branch_id || "");
  const [points, setPoints] = useState(screen?.point_ids || []);
  const save = useFlowAction(saveScreen, { onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{screen ? `Edit ${screen.name}` : "Add a waiting screen"}</DialogTitle>
          <DialogDescription>Shows ticket numbers and rooms only.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ ...(screen ? { id: screen.id } : {}), name, branch_id: branch, point_ids: points });
          }}
        >
          <Field label="Name">
            <input className={inputClass} required minLength={2} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Main waiting area" />
          </Field>
          {setup.branches.length > 1 && (
            <Field label="Branch">
              <SelectField className={inputClass} value={branch} onChange={(e) => setBranch(e.target.value)}>
                <option value="">All branches</option>
                {setup.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </SelectField>
            </Field>
          )}
          <CheckGroup legend="Rooms shown" hint="None ticked means every room." options={setup.points} value={points} onChange={setPoints} />
          <ErrorNote error={save.error} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function ScreensPanel({ setup }) {
  const [editing, setEditing] = useState(null);
  const remove = useFlowAction(deleteScreen);
  const linkOf = (screen) => `${window.location.origin}/display/${screen.token}`;
  return (
    <Panel
      title="Waiting area screens"
      meta={`${setup.screens.length}`}
      action={
        <Button size="sm" onClick={() => setEditing({})}>
          <Plus className="h-3.5 w-3.5" />
          Add
        </Button>
      }
    >
      <ErrorNote error={remove.error} />
      {!setup.screens.length ? (
        <Empty icon={MonitorPlay} title="No screens yet" hint="Add one, then open its link in the browser of the waiting area TV." />
      ) : (
        <ul className="divide-y divide-border">
          {setup.screens.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2 px-5 py-3">
              <p className="min-w-0 flex-1 basis-40 text-[13.5px] font-medium">{s.name}</p>
              <Button variant="outline" size="sm" onClick={() => window.open(linkOf(s), "_blank", "noopener")}>
                Open
              </Button>
              <Button variant="ghost" size="sm" onClick={() => navigator.clipboard.writeText(linkOf(s)).then(() => toast.success("Screen link copied"))}>
                Copy link
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setEditing(s)}>
                Edit
              </Button>
              <Button variant="ghost" size="sm" disabled={remove.isPending} onClick={() => window.confirm(`Remove ${s.name}? Its link stops working.`) && remove.mutate({ id: s.id })}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      {editing && <ScreenDialog screen={editing.id ? editing : null} setup={setup} onClose={() => setEditing(null)} />}
    </Panel>
  );
}
