"use client";

import * as React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";

// A styled dropdown that takes the same props as a native <select>, so it drops in anywhere:
//
//   <SelectField value={v} onChange={(e) => setV(e.target.value)} className={inputClass}>
//     <option value="">Any</option>
//     <optgroup label="Haematology"><option value="fbc">FBC</option></optgroup>
//   </SelectField>
//
// `onChange` receives { target: { value, name } } like a native change event. <option> and
// <optgroup> children are read for their value/label/disabled and rendered as a custom list.
// `className` styles the closed control. Pass `name` (and `required`) to take part in forms.

// Radix forbids "" as an item value; native selects use it for "none". Map it internally.
const EMPTY = "__select_field_empty__";
const toItem = (v) => (v === "" ? EMPTY : v);
const fromItem = (v) => (v === EMPTY ? "" : v);

function textOf(node) {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (React.isValidElement(node)) return textOf(node.props.children);
  return "";
}

// Walks children (arrays, fragments, conditionals) into [{ type: "option" | "group", ... }].
function readOptions(children) {
  const out = [];
  const walk = (nodes, group) => {
    React.Children.forEach(nodes, (child) => {
      if (!React.isValidElement(child)) return;
      if (child.type === React.Fragment) return walk(child.props.children, group);
      if (child.type === "optgroup") {
        const entry = { type: "group", label: child.props.label, options: [] };
        out.push(entry);
        return walk(child.props.children, entry);
      }
      if (child.type === "option") {
        const label = child.props.children;
        const value = child.props.value !== undefined ? String(child.props.value) : textOf(label);
        const option = { type: "option", value, label, text: textOf(label), disabled: !!child.props.disabled };
        if (group) group.options.push(option);
        else out.push(option);
      }
    });
  };
  walk(children, null);
  return out;
}

const Item = React.forwardRef(function Item({ option }, ref) {
  return (
    <SelectPrimitive.Item
      ref={ref}
      value={toItem(option.value)}
      disabled={option.disabled}
      textValue={option.text}
      className="relative flex w-full cursor-default select-none items-center rounded-md py-2 pl-3 pr-9 text-sm outline-none transition-colors data-[disabled]:pointer-events-none data-[highlighted]:bg-primary/10 data-[highlighted]:text-foreground data-[state=checked]:font-medium data-[disabled]:opacity-45"
    >
      <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
      <span className="absolute right-3 flex h-4 w-4 items-center justify-center text-primary">
        <SelectPrimitive.ItemIndicator>
          <Check className="h-4 w-4" strokeWidth={2.25} />
        </SelectPrimitive.ItemIndicator>
      </span>
    </SelectPrimitive.Item>
  );
});

const SelectField = React.forwardRef(function SelectField(
  {
    value,
    defaultValue,
    onChange,
    onValueChange,
    children,
    className,
    disabled,
    name,
    required,
    placeholder,
    // Native-only props with no meaning here.
    multiple: _multiple,
    size: _size,
    // Everything else (id, aria-*, data-*, title, style, autoFocus, onBlur...) goes on the control.
    ...rest
  },
  ref,
) {
  const options = React.useMemo(() => readOptions(children), [children]);
  const flat = React.useMemo(() => options.flatMap((o) => (o.type === "group" ? o.options : [o])), [options]);

  // Native selects show their first option when the value matches nothing; do the same.
  const controlled = value !== undefined;
  const current = controlled ? String(value ?? "") : undefined;
  const shown = controlled && !flat.some((o) => o.value === current) && flat.length && !placeholder ? flat[0].value : current;

  const handleChange = (next) => {
    const v = fromItem(next);
    onChange?.({ target: { value: v, name }, currentTarget: { value: v, name } });
    onValueChange?.(v);
  };

  return (
    <SelectPrimitive.Root
      value={shown !== undefined ? toItem(shown) : undefined}
      defaultValue={defaultValue !== undefined ? toItem(String(defaultValue)) : undefined}
      onValueChange={handleChange}
      disabled={disabled}
      name={name}
      required={required}
    >
      <SelectPrimitive.Trigger
        ref={ref}
        {...rest}
        className={cn(
          "group inline-flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-left text-sm shadow-none transition-colors",
          "hover:border-foreground/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 data-[state=open]:border-primary/60 data-[state=open]:ring-2 data-[state=open]:ring-primary/15",
          "disabled:cursor-not-allowed disabled:opacity-50 data-[placeholder]:text-muted-foreground aria-[invalid=true]:border-destructive",
          className,
        )}
      >
        <span className="min-w-0 grow truncate">
          <SelectPrimitive.Value placeholder={placeholder} />
        </span>
        {/* Kept clear of the edge whatever padding the caller's className sets. */}
        <SelectPrimitive.Icon asChild>
          <ChevronDown className="mr-1 h-4 w-4 shrink-0 opacity-55 transition-transform duration-200 group-data-[state=open]:rotate-180" aria-hidden="true" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>

      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={6}
          collisionPadding={12}
          className="relative z-[100] max-h-[min(var(--radix-select-content-available-height),22rem)] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-[0_18px_40px_-12px_rgba(15,36,33,0.28)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-1 data-[side=top]:slide-in-from-bottom-1"
        >
          <SelectPrimitive.ScrollUpButton className="flex h-6 cursor-default items-center justify-center text-muted-foreground">
            <ChevronUp className="h-4 w-4" />
          </SelectPrimitive.ScrollUpButton>
          <SelectPrimitive.Viewport className="p-1.5">
            {options.map((entry, i) =>
              entry.type === "group" ? (
                <SelectPrimitive.Group key={`g-${entry.label}-${i}`}>
                  <SelectPrimitive.Label className="px-3 pb-1 pt-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                    {entry.label}
                  </SelectPrimitive.Label>
                  {entry.options.map((option) => (
                    <Item key={option.value} option={option} />
                  ))}
                </SelectPrimitive.Group>
              ) : (
                <Item key={entry.value} option={entry} />
              ),
            )}
          </SelectPrimitive.Viewport>
          <SelectPrimitive.ScrollDownButton className="flex h-6 cursor-default items-center justify-center text-muted-foreground">
            <ChevronDown className="h-4 w-4" />
          </SelectPrimitive.ScrollDownButton>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
});

export default SelectField;
export { SelectField };
