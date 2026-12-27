import Link from "next/link";
import { withSearch } from "@/lib/href";

// pay: { kind: "bills" | "deposit" | "instalment", target }
export default function PayLink({ person, pay, children, quiet = false }) {
  const look = quiet ? "border border-border bg-card text-foreground" : "bg-primary text-primary-foreground";
  return (
    <Link href={withSearch("/portal/pay", { person: person.id, kind: pay.kind, target: pay.target || "all" })} className={`flex h-12 items-center justify-center rounded-lg px-5 text-[17px] font-medium ${look}`}>
      {children}
    </Link>
  );
}
