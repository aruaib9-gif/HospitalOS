import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { inputClass } from "@/components/ui-kit/Field";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

// There are more than two hundred banks, so the list can be searched.
export default function BankPicker({ banks, value, onChange }) {
  const [open, setOpen] = useState(false);
  const chosen = banks.find((b) => b.code === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger type="button" aria-label="Bank" className={cn(inputClass, "flex items-center justify-between gap-2 text-left")}>
        <span className={cn("truncate", !chosen && "text-muted-foreground")}>{chosen?.name || "Choose a bank"}</span>
        <ChevronDown className="mr-1 h-4 w-4 shrink-0 opacity-55" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[--radix-popover-trigger-width] min-w-64 p-0">
        <Command>
          <CommandInput placeholder="Search banks" />
          <CommandList>
            <CommandEmpty>No bank with that name.</CommandEmpty>
            <CommandGroup>
              {banks.map((b) => (
                <CommandItem
                  key={b.code}
                  value={`${b.name} ${b.code}`}
                  onSelect={() => {
                    onChange(b.code);
                    setOpen(false);
                  }}
                >
                  <span className="grow">{b.name}</span>
                  {b.code === value && <Check className="h-4 w-4 text-primary" aria-hidden="true" />}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
