import Link from "next/link";

const card = "block rounded-xl border border-border bg-card px-4 py-4";

// Signed in, but not linked to anyone yet.
export default function Welcome() {
  return (
    <section className="space-y-4">
      <h1 className="text-[24px] font-semibold">Link your hospital record</h1>
      <Link href="/portal/activate" className={card}>
        <span className="block text-[17px] font-medium text-primary">I have a code</span>
        <span className="block text-[15px] text-muted-foreground">Reception or the patient gave it to you.</span>
      </Link>
      <Link href="/portal/register" className={card}>
        <span className="block text-[17px] font-medium text-primary">I am a new patient</span>
        <span className="block text-[15px] text-muted-foreground">Send your details before your first visit.</span>
      </Link>
      <p className="text-[15px] text-muted-foreground">Been to the hospital before? Ask reception for a code. Bring your ID.</p>
    </section>
  );
}
