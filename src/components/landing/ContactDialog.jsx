"use client";

import { CheckCircle2, Loader2, Mail, Send } from "lucide-react";
import { useId, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { postJson } from "@/lib/rpc";
import SelectField from "@/components/ui/select-field";

const CONTACT_EMAIL = "hello@hospitalos.com.ng";

const FACILITY_TYPES = [
  ["private_hospital", "Private hospital"],
  ["clinic", "Clinic"],
  ["public_hospital", "Public hospital"],
  ["corporate", "Corporate health centre"],
  ["other", "Other"],
];

const EMPTY = { name: "", email: "", phone: "", facility: "", facility_type: "private_hospital", message: "", website: "" };

// Readable messages for the server's validation codes, per field.
const FIELD_HINTS = {
  name: "Enter your full name.",
  email: "Enter a valid email address.",
  phone: "Keep the phone number under 30 characters.",
  facility: "Enter your facility's name.",
  facility_type: "Choose a facility type.",
  message: "Tell us a little more (at least 10 characters).",
};

function validate(form) {
  const errors = {};
  if (form.name.trim().length < 2) errors.name = FIELD_HINTS.name;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errors.email = FIELD_HINTS.email;
  if (form.facility.trim().length < 2) errors.facility = FIELD_HINTS.facility;
  if (form.message.trim().length < 10) errors.message = FIELD_HINTS.message;
  return errors;
}

// "Talk to us": a button that opens the enquiry form. `className` styles the button.
export default function ContactDialog({ className, children }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState("idle"); // idle | sending | sent
  const [failure, setFailure] = useState("");
  const id = useId();

  const set = (field) => (e) => {
    setForm((f) => ({ ...f, [field]: e.target.value }));
    if (errors[field]) setErrors((errs) => ({ ...errs, [field]: undefined }));
  };

  const onOpenChange = (next) => {
    setOpen(next);
    // Start fresh next time once an enquiry has gone through.
    if (!next && status === "sent") {
      setForm(EMPTY);
      setStatus("idle");
    }
  };

  async function submit(e) {
    e.preventDefault();
    setFailure("");
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    setStatus("sending");
    try {
      await postJson("/api/contact", form);
      setStatus("sent");
    } catch (err) {
      setStatus("idle");
      const fromServer = {};
      for (const issue of err.issues || []) {
        const field = issue.path?.[0];
        if (field && FIELD_HINTS[field]) fromServer[field] = FIELD_HINTS[field];
      }
      if (Object.keys(fromServer).length) setErrors(fromServer);
      else if (err.status === 429) setFailure("You've sent several messages already. Please try again in an hour, or email us.");
      else setFailure(err.message || "We couldn't send your message. Please try again, or email us.");
    }
  }

  const field = (name) => ({
    id: `${id}-${name}`,
    value: form[name],
    onChange: set(name),
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `${id}-${name}-error` : undefined,
    disabled: status === "sending",
  });

  const errorFor = (name) =>
    errors[name] ? (
      <p id={`${id}-${name}-error`} className="text-xs text-destructive">
        {errors[name]}
      </p>
    ) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <button type="button" className={className}>
          {children}
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        {status === "sent" ? (
          <div className="flex flex-col items-center py-6 text-center">
            <span className="grid h-14 w-14 place-items-center rounded-full bg-primary/10 text-primary">
              <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
            </span>
            <DialogTitle className="mt-5 text-xl">Thanks, {form.name.trim().split(/\s+/)[0]}!</DialogTitle>
            <DialogDescription className="mt-2 max-w-sm">
              Your message is with our team. We&rsquo;ll reply to <strong className="text-foreground">{form.email.trim()}</strong>{" "}
              within one working day.
            </DialogDescription>
            <button type="button" onClick={() => onOpenChange(false)} className="landing-btn-primary mt-7 h-11 px-6">
              Done
            </button>
          </div>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="text-xl">Talk to us</DialogTitle>
              <DialogDescription>
                Tell us about your facility and we&rsquo;ll get back to you within one working day.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={submit} noValidate className="mt-2 grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor={`${id}-name`}>Your name</Label>
                  <Input {...field("name")} autoComplete="name" maxLength={100} />
                  {errorFor("name")}
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor={`${id}-email`}>Work email</Label>
                  <Input {...field("email")} type="email" autoComplete="email" maxLength={254} />
                  {errorFor("email")}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor={`${id}-phone`}>
                    Phone <span className="font-normal text-muted-foreground">(optional)</span>
                  </Label>
                  <Input {...field("phone")} type="tel" autoComplete="tel" maxLength={30} placeholder="0803 123 4567" />
                  {errorFor("phone")}
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor={`${id}-facility_type`}>Facility type</Label>
                  <SelectField
                    {...field("facility_type")}
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  >
                    {FACILITY_TYPES.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </SelectField>
                </div>
              </div>

              <div className="grid gap-1.5">
                <Label htmlFor={`${id}-facility`}>Facility name</Label>
                <Input {...field("facility")} autoComplete="organization" maxLength={150} />
                {errorFor("facility")}
              </div>

              <div className="grid gap-1.5">
                <Label htmlFor={`${id}-message`}>How can we help?</Label>
                <Textarea
                  {...field("message")}
                  rows={4}
                  maxLength={3000}
                  placeholder="e.g. number of branches and beds, the modules you need, when you'd like to start"
                />
                {errorFor("message")}
              </div>

              {/* Honeypot: hidden from people and screen readers; bots fill it in. */}
              <div className="absolute -left-[9999px] h-px w-px overflow-hidden" aria-hidden="true">
                <label htmlFor={`${id}-website`}>Website</label>
                <input id={`${id}-website`} tabIndex={-1} autoComplete="off" value={form.website} onChange={set("website")} />
              </div>

              {failure && (
                <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                  {failure}
                </p>
              )}

              <div className="flex flex-col-reverse items-center gap-3 pt-1 sm:flex-row sm:justify-between">
                <a href={`mailto:${CONTACT_EMAIL}`} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
                  <Mail className="h-4 w-4" aria-hidden="true" /> Or email {CONTACT_EMAIL}
                </a>
                <button type="submit" disabled={status === "sending"} className="landing-btn-primary h-11 w-full px-6 disabled:opacity-70 sm:w-auto">
                  {status === "sending" ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="h-4 w-4" aria-hidden="true" />
                  )}
                  {status === "sending" ? "Sending…" : "Send message"}
                </button>
              </div>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
