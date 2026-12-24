import { Fragment } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  BadgeCheck,
  BellRing,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Eye,
  FileLock2,
  FlaskConical,
  Building2,
  KeyRound,
  Lock,
  Mail,
  Pill,
  ScanLine,
  ShieldCheck,
  Stethoscope,
  Timer,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import BrandMark from "@/components/shell/BrandMark";
import ContactDialog from "@/components/landing/ContactDialog";
import LandingEffects from "@/components/landing/LandingEffects";
import LandingNav from "@/components/landing/LandingNav";
import { PHOTOS } from "@/components/landing/photos";

export const metadata = {
  title: "HospitalOS · The hospital information system built for Nigeria",
  description:
    "Registration, triage, consultations, laboratory, pharmacy, radiology, billing and HMO claims in one secure patient record. HospitalOS runs private hospitals, clinics, public hospitals and corporate health centres.",
  openGraph: {
    title: "HospitalOS · Run your whole hospital from one secure workspace",
    description: "One patient record from the front desk to the ward, built for Nigerian healthcare.",
    images: [{ url: `${PHOTOS.hero.src}&w=1200&h=630`, width: 1200, height: 630, alt: PHOTOS.hero.alt }],
  },
};

const CONTACT_EMAIL = "hello@hospitalos.com.ng";

const MODULES = [
  { icon: UserPlus, title: "Reception & records", text: "Register patients in seconds with automatic MRNs, payer details and next of kin. Merge duplicates safely." },
  { icon: Timer, title: "Queue & triage", text: "Issue tickets, call patients to rooms, record vitals and triage priority so the sickest are seen first." },
  { icon: Stethoscope, title: "Consultations & EMR", text: "Structured notes, ICD-10 diagnoses, templates and a timeline of every encounter in one chart." },
  { icon: FlaskConical, title: "Laboratory", text: "Orders flow straight to the bench: sample collection, result entry, validation and release to the doctor." },
  { icon: Pill, title: "Pharmacy & stock", text: "Prescriptions arrive ready to review and dispense, with stock levels, transfers and approvals tracked." },
  { icon: ScanLine, title: "Radiology & imaging", text: "Worklists, protocols, reporting and links to your PACS and DICOM modality worklist." },
  { icon: Wallet, title: "Billing & payments", text: "Charges post automatically from care. Take deposits, settle bills online with Paystack, and bill HMOs and NHIA." },
  { icon: CalendarClock, title: "Workforce", text: "Staff credentials and licence expiry, rosters, shift swaps, leave and attendance in one place." },
  { icon: Eye, title: "Audit & privacy", text: "Every chart opened is logged. Restricted records, break-glass access and privacy reviews built in." },
];

const FACILITIES = ["Private hospitals", "Independent clinics", "Public hospitals", "Corporate health centres"];
const PAYERS = ["Self-pay", "HMO", "NHIA", "Corporate"];

const SECURITY = [
  { icon: KeyRound, title: "Two-factor sign-in", text: "Authenticator app or text-message codes, required for clinical roles." },
  { icon: Users, title: "Role-based access", text: "Doctors, nurses, lab, pharmacy, cashiers and admins each see only what their role allows." },
  { icon: BellRing, title: "Break-glass with review", text: "Emergency access to a restricted chart asks for a reason and is flagged for review." },
  { icon: ClipboardList, title: "Complete audit trail", text: "Who opened which record, when and why: searchable and exportable." },
  { icon: Lock, title: "Session protection", text: "Idle workstations lock themselves, and a password reset signs out every device." },
  { icon: FileLock2, title: "Your data, your choice", text: "Run in the cloud or on your own servers. Each facility's records are kept separate." },
];

const STEPS = [
  { n: "01", icon: Building2, title: "Set up your facility", text: "We create your hospital's workspace with your branches, departments, MRN format and the modules you need." },
  { n: "02", icon: Users, title: "Invite your team", text: "Add staff by email and give each person a role. They create a password, turn on two-factor sign-in and they're in." },
  { n: "03", icon: Activity, title: "Go live, department by department", text: "Start at reception and the consulting rooms, then bring the lab, pharmacy, radiology and billing on board." },
];

const STATS = [
  { value: 9, label: "connected modules" },
  { value: 4, label: "payer types billed" },
  { value: 2, label: "ways to verify sign-in" },
  { value: 1, label: "record per patient" },
];

const HEADLINE = ["Run", "your", "whole", "hospital", "from"];
const HEADLINE_ACCENT = ["one", "secure", "workspace."];

// Depth for the pointer parallax on the hero collage (pixels at the edge of the box).
const depth = (px) => ({ translate: `calc(var(--px, 0) * ${px}px) calc(var(--py, 0) * ${px}px)` });

function Photo({ photo, className = "", sizes, eager = false, position = "object-center", kenburns = false }) {
  return (
    <div className={`overflow-hidden ${/\babsolute\b/.test(className) ? "" : "relative"} ${className}`}>
      <Image
        src={photo.src}
        alt={photo.alt}
        fill
        sizes={sizes}
        className={`object-cover ${position} ${kenburns ? "landing-kenburns" : ""}`}
        {...(eager ? { loading: "eager", fetchPriority: "high" } : {})}
      />
    </div>
  );
}

function Eyebrow({ children, dark = false }) {
  return (
    <p className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] ${dark ? "bg-white/10 text-[#7fe0c9]" : "bg-[hsl(168_28%_93%)] text-primary"}`}>
      <span className="relative flex h-1.5 w-1.5">
        <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${dark ? "bg-[#7fe0c9]" : "bg-primary"}`} />
        <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${dark ? "bg-[#7fe0c9]" : "bg-primary"}`} />
      </span>
      {children}
    </p>
  );
}

function Check({ children, delay = 0 }) {
  return (
    <li className="flex gap-3" data-reveal="up" data-delay={delay}>
      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[hsl(168_58%_40%)]" aria-hidden="true" />
      <span>{children}</span>
    </li>
  );
}

function SectionIntro({ eyebrow, title, text }) {
  return (
    <div className="mx-auto max-w-3xl text-center" data-reveal="up">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 className="mt-5 text-4xl font-extrabold tracking-[-0.03em] sm:text-5xl">{title}</h2>
      {text && <p className="mt-5 text-lg text-[hsl(170_8%_38%)]">{text}</p>}
    </div>
  );
}

function Chips() {
  return [...FACILITIES, ...PAYERS.map((p) => `${p} billing`)].map((f) => (
    <li key={f} className="flex items-center gap-2 whitespace-nowrap rounded-full border border-[hsl(162_10%_86%)] bg-white px-5 py-2.5 text-sm font-medium shadow-sm">
      <span className="h-1.5 w-1.5 rounded-full bg-[#3bbf9f]" />
      {f}
    </li>
  ));
}

export default function LandingPage() {
  return (
    <div className="landing min-h-screen overflow-x-clip bg-white text-[hsl(172_30%_10%)]">
      <LandingEffects />
      <LandingNav />

      {/* ---------------------------------------------------------------- Hero */}
      <section className="relative overflow-hidden bg-[#0b2420] pb-24 pt-32 text-white sm:pt-40 lg:pb-32">
        <div className="landing-grid landing-grid-move pointer-events-none absolute inset-0 opacity-[0.35]" aria-hidden="true" />
        <div className="landing-drift pointer-events-none absolute -left-40 top-10 h-[520px] w-[520px] rounded-full bg-[#1f8f78] opacity-30 blur-[120px]" aria-hidden="true" />
        <div className="landing-drift-slow pointer-events-none absolute -right-20 bottom-0 h-[420px] w-[420px] rounded-full bg-[#e9a23b] opacity-[0.14] blur-[120px]" aria-hidden="true" />
        <div className="landing-drift pointer-events-none absolute right-1/3 top-1/3 h-[260px] w-[260px] rounded-full bg-[#3bbf9f] opacity-[0.12] blur-[100px] [animation-delay:-6s]" aria-hidden="true" />

        <div className="relative mx-auto grid max-w-7xl items-center gap-16 px-5 sm:px-8 lg:grid-cols-[1.05fr_1fr]">
          <div>
            <div className="landing-rise">
              <Eyebrow dark>Hospital information system · Built for Nigeria</Eyebrow>
            </div>
            <h1 className="mt-7 text-[2.6rem] font-extrabold leading-[1.08] tracking-[-0.03em] sm:text-6xl lg:text-[4.1rem]">
              {HEADLINE.map((w, i) => (
                <Fragment key={w}>
                  <span className="landing-word" style={{ animationDelay: `${120 + i * 70}ms` }}>
                    {w}
                  </span>{" "}
                </Fragment>
              ))}
              {HEADLINE_ACCENT.map((w, i) => (
                <Fragment key={w}>
                <span
                  className="landing-word landing-shimmer bg-gradient-to-r from-[#7fe0c9] via-[#f3c97a] to-[#7fe0c9] bg-clip-text text-transparent"
                  style={{ animationDelay: `${120 + (HEADLINE.length + i) * 70}ms, 0ms` }}
                >
                  {w}
                </span>
                {i < HEADLINE_ACCENT.length - 1 ? " " : ""}
                </Fragment>
              ))}
            </h1>
            <p className="landing-rise mt-6 max-w-xl text-lg leading-relaxed text-white/70 [animation-delay:700ms]">
              Registration, triage, consultations, lab, pharmacy, imaging, billing and HMO claims, connected in a single patient
              record your whole team can trust.
            </p>
            <div className="landing-rise mt-9 flex flex-col gap-3 sm:flex-row [animation-delay:850ms]">
              <Link href="/register" className="landing-btn-primary h-14 px-7 text-base">
                Get started <ArrowRight className="landing-arrow h-5 w-5" aria-hidden="true" />
              </Link>
              <a href="#modules" className="landing-btn-ghost h-14 px-7 text-base">
                Explore the modules
              </a>
            </div>
            <ul className="mt-10 flex flex-wrap gap-x-6 gap-y-3 text-sm text-white/65">
              {["Two-factor sign-in", "Every record access audited", "Paystack & HMO billing"].map((t, i) => (
                <li key={t} className="landing-rise flex items-center gap-2" style={{ animationDelay: `${1000 + i * 120}ms` }}>
                  <BadgeCheck className="h-4 w-4 text-[#7fe0c9]" aria-hidden="true" />
                  {t}
                </li>
              ))}
            </ul>
          </div>

          {/* Collage: photos pop in, drift with the pointer, and slowly zoom */}
          <div className="relative mx-auto w-full max-w-[560px]" data-parallax>
            <div className="grid grid-cols-[1.25fr_1fr] gap-4" style={depth(-10)}>
              <div className="landing-pop row-span-2 [animation-delay:200ms]">
                <Photo photo={PHOTOS.hero} eager kenburns position="object-top" sizes="(min-width:1024px) 320px, 55vw" className="aspect-[3/4] h-full rounded-[28px] ring-1 ring-white/15" />
              </div>
              <div className="landing-pop [animation-delay:380ms]">
                <Photo photo={PHOTOS.surgeon} kenburns sizes="(min-width:1024px) 240px, 40vw" className="aspect-square rounded-[24px] ring-1 ring-white/15" />
              </div>
              <div className="landing-pop [animation-delay:520ms]">
                <Photo photo={PHOTOS.lab} kenburns sizes="(min-width:1024px) 240px, 40vw" className="aspect-square rounded-[24px] ring-1 ring-white/15" />
              </div>
            </div>

            {/* Floating product cards (closer layer: they move more) */}
            <div className="absolute -left-4 bottom-20 hidden sm:block sm:-left-12" style={depth(22)}>
              <div className="landing-card w-[230px] rounded-2xl bg-white/95 p-4 text-[hsl(172_30%_10%)] shadow-2xl backdrop-blur [--d:900ms]">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[hsl(170_8%_40%)]">Now serving</p>
                <div className="mt-2 flex items-end justify-between">
                  <p className="font-heading text-3xl font-extrabold tracking-tight text-primary">A-014</p>
                  <p className="text-right text-xs text-[hsl(170_8%_40%)]">
                    Consulting room 3<br />
                    <span className="font-medium text-[hsl(172_30%_10%)]">General OPD</span>
                  </p>
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[hsl(160_12%_93%)]">
                  <div className="landing-progress h-full rounded-full bg-gradient-to-r from-primary to-[#3bbf9f]" />
                </div>
              </div>
            </div>

            <div className="absolute -right-3 top-[42%] hidden sm:block sm:-right-10" style={depth(30)}>
              <div className="landing-card w-[240px] rounded-2xl bg-white/95 p-4 text-[hsl(172_30%_10%)] shadow-2xl backdrop-blur [--d:1150ms]">
                <div className="flex items-center gap-3">
                  <span className="relative grid h-10 w-10 place-items-center rounded-xl bg-[hsl(168_28%_93%)] text-primary">
                    <span className="absolute inset-0 animate-ping rounded-xl bg-[#3bbf9f]/30 [animation-duration:2.4s]" />
                    <FlaskConical className="relative h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold">Result released</p>
                    <p className="text-xs text-[hsl(170_8%_40%)]">Full blood count · validated</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="absolute -bottom-7 right-4" style={depth(18)}>
              <div className="landing-card flex items-center gap-3 rounded-2xl bg-[#e9a23b] px-4 py-3 text-[#2a1a03] shadow-2xl [--d:1400ms]">
                <CreditCard className="h-5 w-5" aria-hidden="true" />
                <div>
                  <p className="text-sm font-bold">₦18,500 settled</p>
                  <p className="text-xs opacity-75">Paid online · receipt sent</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <a href="#built-for" className="landing-scroll-cue absolute bottom-6 left-1/2 hidden -translate-x-1/2 lg:block" aria-label="Scroll down">
          <span className="block h-10 w-6 rounded-full border-2 border-white/30">
            <span className="mx-auto mt-2 block h-2 w-1 rounded-full bg-white/70" />
          </span>
        </a>
      </section>

      {/* ------------------------------------------------- Built for (marquee) */}
      <section id="built-for" className="border-b border-[hsl(162_10%_90%)] bg-[hsl(150_14%_97%)] py-10">
        <p className="mb-6 text-center text-sm font-semibold uppercase tracking-[0.18em] text-[hsl(170_8%_40%)]">Built for every kind of facility</p>
        <div className="landing-marquee relative overflow-hidden">
          <div className="landing-marquee-track flex w-max gap-4">
            <ul className="flex gap-4">
              <Chips />
            </ul>
            <ul className="flex gap-4" aria-hidden="true">
              <Chips />
            </ul>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------- Stats */}
      <section className="py-16">
        <dl className="mx-auto grid max-w-5xl grid-cols-2 gap-8 px-5 sm:px-8 md:grid-cols-4">
          {STATS.map((s, i) => (
            <div key={s.label} className="text-center" data-reveal="up" data-delay={i * 100}>
              <dt className="sr-only">{s.label}</dt>
              <dd>
                <span className="block bg-gradient-to-b from-primary to-[#3bbf9f] bg-clip-text font-heading text-6xl font-extrabold tracking-tight text-transparent" data-count={s.value}>
                  {s.value}
                </span>
                <span className="mt-2 block text-sm font-medium text-[hsl(170_8%_40%)]">{s.label}</span>
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {/* ----------------------------------------------------------- Modules */}
      <section id="modules" className="scroll-mt-20 pb-24 pt-8 sm:pb-32">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <SectionIntro
            eyebrow="Everything in one place"
            title="Nine connected modules. One patient record."
            text="Turn on what each facility needs. Every module writes to the same chart, so nothing is typed twice and nothing gets lost between departments."
          />

          <div className="mt-16 grid gap-5 sm:grid-cols-2 lg:grid-cols-3" data-spotlight>
            {MODULES.map(({ icon: Icon, title, text }, i) => (
              <article
                key={title}
                data-spot
                data-reveal="up"
                data-delay={(i % 3) * 110 + Math.floor(i / 3) * 60}
                className="landing-spot group relative overflow-hidden rounded-3xl border border-[hsl(162_10%_90%)] bg-white p-7 transition-[transform,box-shadow,border-color] duration-300 hover:-translate-y-1.5 hover:border-transparent hover:shadow-[0_24px_60px_-24px_rgba(12,95,83,0.35)]"
              >
                <div className="absolute inset-x-0 top-0 h-1 origin-left scale-x-0 bg-gradient-to-r from-primary to-[#3bbf9f] transition-transform duration-500 group-hover:scale-x-100" />
                <span className="relative grid h-12 w-12 place-items-center rounded-2xl bg-[hsl(168_28%_93%)] text-primary transition-all duration-300 group-hover:rotate-[-8deg] group-hover:scale-110 group-hover:bg-primary group-hover:text-white">
                  <Icon className="h-6 w-6" aria-hidden="true" />
                </span>
                <h3 className="relative mt-6 text-lg font-bold tracking-tight">{title}</h3>
                <p className="relative mt-2 leading-relaxed text-[hsl(170_8%_38%)]">{text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------- Feature: one record */}
      <section className="overflow-hidden bg-[hsl(150_14%_97%)] py-24 sm:py-32">
        <div className="mx-auto grid max-w-7xl items-center gap-16 px-5 sm:px-8 lg:grid-cols-2">
          <div className="relative" data-reveal="left">
            <Photo photo={PHOTOS.team} kenburns sizes="(min-width:1024px) 600px, 100vw" className="aspect-[4/3] rounded-[32px] shadow-[0_40px_80px_-40px_rgba(11,36,32,0.6)]" />
            <div className="absolute -bottom-8 -right-4 hidden w-[260px] rounded-2xl bg-white p-5 shadow-2xl sm:block" data-reveal="up" data-delay="300">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[hsl(170_8%_40%)]">Today&rsquo;s encounter</p>
              <ol className="mt-3 space-y-2.5 text-sm">
                {[
                  ["Registered", "08:12"],
                  ["Vitals & triage", "08:24"],
                  ["Seen by doctor", "08:51"],
                  ["Lab ordered", "09:02"],
                ].map(([step, time], i) => (
                  <li key={step} className="flex items-center gap-3" data-reveal="right" data-delay={500 + i * 220}>
                    <span className={`h-2.5 w-2.5 rounded-full ${i === 3 ? "animate-pulse bg-[#e9a23b] ring-4 ring-[#e9a23b]/20" : "bg-primary"}`} />
                    <span className="flex-1 font-medium">{step}</span>
                    <span className="font-mono text-xs text-[hsl(170_8%_40%)]">{time}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
          <div data-reveal="right">
            <Eyebrow>Connected care</Eyebrow>
            <h2 className="mt-5 text-4xl font-extrabold tracking-[-0.03em] sm:text-[2.75rem] sm:leading-[1.1]">
              One record from the front desk to the ward.
            </h2>
            <p className="mt-5 text-lg leading-relaxed text-[hsl(170_8%_38%)]">
              Every step of the visit lands in the same chart: who registered the patient, the vitals, the consultation, the orders and
              the bill. Clinicians see the full picture, and administrators see where time goes.
            </p>
            <ul className="mt-8 space-y-4 text-[15px]">
              <Check delay={200}>A patient timeline across every visit, department and branch</Check>
              <Check delay={320}>Notes with templates and ICD-10 coding, signed and amendable with history</Check>
              <Check delay={440}>Allergies, payer and next-of-kin details always one glance away</Check>
            </ul>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------- Feature: lab & pharmacy */}
      <section className="overflow-hidden py-24 sm:py-32">
        <div className="mx-auto grid max-w-7xl items-center gap-16 px-5 sm:px-8 lg:grid-cols-2">
          <div className="lg:order-2">
            <div className="relative mx-auto h-[460px] max-w-[560px] sm:h-[520px]">
              <div className="absolute left-0 top-0 h-[78%] w-[66%]" data-reveal="zoom">
                <Photo photo={PHOTOS.lab} kenburns sizes="(min-width:1024px) 360px, 70vw" className="h-full w-full rounded-[32px] shadow-xl" />
              </div>
              <div className="absolute bottom-0 right-0 h-[60%] w-[58%]" data-reveal="up" data-delay="250">
                <Photo photo={PHOTOS.pharmacy} kenburns sizes="(min-width:1024px) 320px, 60vw" className="h-full w-full rounded-[32px] border-[6px] border-white shadow-2xl" />
              </div>
              <div className="absolute bottom-10 left-4" data-reveal="left" data-delay="550">
                <div className="landing-float rounded-2xl bg-[#0b2420] px-5 py-4 text-white shadow-2xl">
                  <p className="text-xs uppercase tracking-[0.16em] text-[#7fe0c9]">Prescription</p>
                  <p className="mt-1 flex items-center gap-2 font-semibold">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-[#3bbf9f]" />
                    Ready to dispense
                  </p>
                </div>
              </div>
            </div>
          </div>
          <div className="lg:order-1" data-reveal="left">
            <Eyebrow>Lab & pharmacy</Eyebrow>
            <h2 className="mt-5 text-4xl font-extrabold tracking-[-0.03em] sm:text-[2.75rem] sm:leading-[1.1]">
              Results and prescriptions that never get lost.
            </h2>
            <p className="mt-5 text-lg leading-relaxed text-[hsl(170_8%_38%)]">
              No more paper request forms walking between buildings. Orders go straight to the lab and pharmacy queues, and results come
              back to the doctor who asked for them.
            </p>
            <ul className="mt-8 space-y-4 text-[15px]">
              <Check delay={200}>Sample collection, result entry and validation before anything is released</Check>
              <Check delay={320}>Critical results flagged so the right clinician is told quickly</Check>
              <Check delay={440}>Dispensing tied to stock, with transfers and adjustments approved and logged</Check>
            </ul>
          </div>
        </div>
      </section>

      {/* -------------------------------------------------------- Photo band */}
      <section aria-label="Care teams" className="px-5 sm:px-8">
        <div className="mx-auto grid max-w-7xl gap-5 md:grid-cols-3">
          {[
            [PHOTOS.nurse, "Nurses", "Vitals, triage and handovers recorded at the bedside."],
            [PHOTOS.child, "Doctors", "Every history, result and prescription in one chart."],
            [PHOTOS.surgeon, "Theatre & wards", "Orders, notes and charges that follow the patient."],
          ].map(([photo, title, text], i) => (
            <figure key={title} className="group relative h-[420px] overflow-hidden rounded-[32px]" data-reveal="zoom" data-delay={i * 140}>
              <Image src={photo.src} alt={photo.alt} fill sizes="(min-width:768px) 33vw, 100vw" className="object-cover transition-transform duration-[1200ms] ease-out group-hover:scale-110" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0b2420] via-[#0b2420]/30 to-transparent transition-opacity duration-500 group-hover:opacity-90" />
              <figcaption className="absolute inset-x-0 bottom-0 p-7 text-white transition-transform duration-500 group-hover:-translate-y-2">
                <p className="font-heading text-2xl font-bold">{title}</p>
                <p className="mt-1 text-white/75">{text}</p>
                <span className="mt-4 block h-0.5 w-10 origin-left rounded-full bg-[#7fe0c9] transition-transform duration-500 group-hover:scale-x-[3]" />
              </figcaption>
            </figure>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------- How it works */}
      <section id="workflow" className="scroll-mt-20 py-24 sm:py-32">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <SectionIntro eyebrow="How it works" title="Up and running without the upheaval." />
          <ol className="relative mt-16 grid gap-6 lg:grid-cols-3">
            <div
              className="absolute left-[16%] right-[16%] top-16 z-[1] hidden h-0.5 rounded-full bg-gradient-to-r from-[#3bbf9f] via-primary to-[#e9a23b] lg:block"
              data-reveal="line"
              data-delay="300"
              aria-hidden="true"
            />
            {STEPS.map(({ n, icon: Icon, title, text }, i) => (
              <li key={n} className="group relative rounded-3xl bg-[hsl(150_14%_97%)] p-8 text-center transition-colors duration-300 hover:bg-[hsl(168_28%_93%)]" data-reveal="up" data-delay={i * 220}>
                <span className="relative z-[2] mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-primary text-white shadow-[0_16px_30px_-12px_rgba(12,95,83,0.7)] transition-transform duration-500 group-hover:rotate-[8deg] group-hover:scale-110">
                  <span className="landing-ring absolute inset-0 rounded-2xl" style={{ animationDelay: `${i * 0.8}s` }} />
                  <Icon className="relative h-7 w-7" aria-hidden="true" />
                </span>
                <p className="mt-6 font-mono text-sm font-semibold text-[hsl(168_58%_36%)]">{n}</p>
                <h3 className="mt-2 text-xl font-bold tracking-tight">{title}</h3>
                <p className="mt-3 leading-relaxed text-[hsl(170_8%_38%)]">{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ----------------------------------------------------------- Security */}
      <section id="security" className="relative scroll-mt-20 overflow-hidden bg-[#0b2420] py-24 text-white sm:py-32">
        <div className="absolute inset-0 opacity-[0.18]">
          <Image src={PHOTOS.ward.src} alt="" fill sizes="100vw" className="landing-kenburns object-cover" />
        </div>
        <div className="absolute inset-0 bg-gradient-to-b from-[#0b2420] via-[#0b2420]/85 to-[#0b2420]" />
        <div className="landing-drift-slow pointer-events-none absolute -right-40 top-20 h-[480px] w-[480px] rounded-full bg-[#1f8f78] opacity-20 blur-[120px]" aria-hidden="true" />
        <div className="relative mx-auto max-w-7xl px-5 sm:px-8">
          <div className="grid gap-14 lg:grid-cols-[1fr_1.4fr] lg:items-start">
            <div className="lg:sticky lg:top-28" data-reveal="left">
              <Eyebrow dark>Security & privacy</Eyebrow>
              <h2 className="mt-5 text-4xl font-extrabold tracking-[-0.03em] sm:text-5xl">Patient data guarded at every door.</h2>
              <p className="mt-5 text-lg leading-relaxed text-white/70">
                HospitalOS denies access by default. Every person gets only what their role needs, and every look at a record leaves a
                trace, helping you meet the Nigeria Data Protection Act.
              </p>
              <div className="mt-8 flex items-center gap-4 rounded-2xl border border-white/10 bg-white/5 p-5">
                <span className="relative grid h-12 w-12 shrink-0 place-items-center">
                  <span className="landing-ring absolute inset-0 rounded-full" />
                  <ShieldCheck className="relative h-10 w-10 text-[#7fe0c9]" aria-hidden="true" />
                </span>
                <p className="text-sm text-white/75">
                  Encrypted connections, hashed passwords and signed sessions as standard, with rate limits against password guessing.
                </p>
              </div>
            </div>
            <div className="grid gap-5 sm:grid-cols-2" data-spotlight>
              {SECURITY.map(({ icon: Icon, title, text }, i) => (
                <div
                  key={title}
                  data-spot
                  data-reveal="up"
                  data-delay={(i % 2) * 120 + Math.floor(i / 2) * 90}
                  className="landing-spot landing-spot-dark group relative overflow-hidden rounded-3xl border border-white/10 bg-white/[0.04] p-7 backdrop-blur transition-[transform,background-color,border-color] duration-300 hover:-translate-y-1 hover:border-[#7fe0c9]/30"
                >
                  <Icon className="relative h-7 w-7 text-[#7fe0c9] transition-transform duration-300 group-hover:scale-110" aria-hidden="true" />
                  <h3 className="relative mt-5 text-lg font-bold">{title}</h3>
                  <p className="relative mt-2 leading-relaxed text-white/65">{text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------------- CTA */}
      <section id="contact" className="scroll-mt-20 px-5 py-24 sm:px-8 sm:py-32">
        <div
          className="landing-gradient relative mx-auto max-w-7xl overflow-hidden rounded-[40px] text-white shadow-[0_50px_100px_-40px_rgba(12,95,83,0.8)]"
          data-reveal="zoom"
        >
          <div className="landing-grid landing-grid-move pointer-events-none absolute inset-0 opacity-25" aria-hidden="true" />
          <div className="relative grid items-center lg:grid-cols-[1.2fr_1fr]">
            <div className="p-10 sm:p-16">
              <h2 className="text-4xl font-extrabold tracking-[-0.03em] sm:text-5xl">Ready to bring your hospital onto one system?</h2>
              <p className="mt-5 max-w-lg text-lg text-white/75">
                Tell us about your facility and we&rsquo;ll set up your workspace, or create your account if your hospital already uses
                HospitalOS.
              </p>
              <div className="mt-9 flex flex-col gap-3 sm:flex-row">
                <ContactDialog className="landing-btn-light h-14 px-7 text-base">
                  <Mail className="h-5 w-5" aria-hidden="true" /> Talk to us
                </ContactDialog>
                <Link href="/register" className="landing-btn-ghost h-14 px-7 text-base">
                  Create your account
                </Link>
              </div>
            </div>
            <div className="relative hidden h-full min-h-[420px] overflow-hidden lg:block">
              <Image src={PHOTOS.child.src} alt={PHOTOS.child.alt} fill sizes="40vw" className="landing-kenburns object-cover" />
              <div className="absolute inset-0 bg-gradient-to-r from-[#0e6b5c] to-transparent" />
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ Footer */}
      <footer className="bg-[#0b2420] text-white/70">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 sm:px-8 md:grid-cols-[1.5fr_1fr_1fr_1fr]" data-reveal="up">
          <div>
            <BrandMark />
            <p className="mt-5 max-w-xs text-sm leading-relaxed">
              The hospital information system and EMR built for Nigerian healthcare facilities.
            </p>
          </div>
          <div>
            <p className="text-sm font-semibold text-white">Product</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li><a className="landing-link" href="#modules">Modules</a></li>
              <li><a className="landing-link" href="#workflow">How it works</a></li>
              <li><a className="landing-link" href="#security">Security</a></li>
            </ul>
          </div>
          <div>
            <p className="text-sm font-semibold text-white">Account</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li><Link className="landing-link" href="/login">Sign in</Link></li>
              <li><Link className="landing-link" href="/register">Create account</Link></li>
              <li><Link className="landing-link" href="/forgot-password">Reset password</Link></li>
            </ul>
          </div>
          <div>
            <p className="text-sm font-semibold text-white">Contact</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li><a className="landing-link" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className="mx-auto max-w-7xl px-5 py-6 text-xs text-white/45 sm:px-8">
            <p>© 2026 HospitalOS. All rights reserved.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
