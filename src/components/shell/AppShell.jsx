"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import SignOutDialog from "@/components/shell/SignOutDialog";
import {
  BadgeCheck,
  BarChart3,
  Boxes,
  Building2,
  CalendarRange,
  ClipboardCheck,
  Wallet,
  CalendarClock,
  CalendarDays,
  CreditCard,
  DoorOpen,
  Download,
  FileText,
  Flag,
  FlaskConical,
  FolderLock,
  HeartPulse,
  KeyRound,
  LayoutGrid,
  ListOrdered,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  MonitorPlay,
  Package,
  Pill,
  Receipt,
  Route,
  Scan,
  ScrollText,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Star,
  Stethoscope,
  Users,
  UserCheck,
  UserCog,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/hospital/queries";
import { initials } from "@/lib/hospital/format";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import BrandMark from "@/components/shell/BrandMark";
import NotProvisioned from "@/components/shell/NotProvisioned";
import BranchSwitcher, { useWorkingBranch } from "@/components/shell/BranchSwitcher";
import SessionGuard from "@/components/shell/SessionGuard";
import MfaRequired from "@/components/shell/MfaRequired";

const FACILITY_NAV = [
  { to: "/dashboard", label: "Outpatient board", icon: LayoutGrid, perm: "patient.read", module: "opd", exact: true },
  { to: "/reception", label: "Reception", icon: CalendarClock, perm: "appointment.book", module: "opd" },
  { to: "/triage", label: "Triage", icon: Stethoscope, perm: "triage.record", module: "opd" },
  { to: "/queue", label: "Doctor queue", icon: ListOrdered, perm: "queue.call", module: "opd" },
  { to: "/flow/room", label: "My room", icon: DoorOpen, perm: "flow.room", module: "opd" },
  { to: "/flow/board", label: "Journey board", icon: Route, perm: "flow.board", module: "opd" },
  { to: "/flow/charge", label: "Nurse in charge", icon: HeartPulse, perm: "flow.supervise", module: "opd" },
  { to: "/patients", label: "Patients", icon: Users, perm: "patient.read", module: "records" },
  { to: "/patient-access", label: "Portal access", icon: Smartphone, perm: "portal.invite", module: "records" },
  { to: "/patient-messages", label: "Patient messages", icon: MessageSquare, perm: "message.handle", module: "records" },
  { to: "/patient-updates", label: "Patient updates", icon: ClipboardCheck, perm: "emr.write", module: "emr" },
  { to: "/results-to-release", label: "Results to release", icon: FileText, perm: "note.sign", module: "emr" },
  { to: "/repeat-requests", label: "Repeat requests", icon: Pill, perm: "rx.prescribe", module: "pharmacy" },
  { to: "/lab", label: "Laboratory", icon: FlaskConical, perm: "lab.view", module: "lab" },
  { to: "/imaging", label: "Radiology", icon: Scan, perm: "imaging.view", module: "radiology", exact: true },
  { to: "/imaging/worklist", label: "Imaging worklist", icon: ListOrdered, perm: "imaging.perform", module: "radiology" },
  { to: "/imaging/reporting", label: "Reporting", icon: FileText, perm: "report.draft", module: "radiology" },
  { to: "/imaging/alerts", label: "Critical findings", icon: ShieldAlert, perm: "critical.notify", module: "radiology" },
  { to: "/imaging/release", label: "Image release", icon: Download, perm: "image.release", module: "radiology" },
  { to: "/imaging/catalog", label: "Imaging catalogue", icon: Scan, perm: "imaging.catalog", module: "radiology" },
  { to: "/pharmacy", label: "Pharmacy", icon: Pill, perm: "pharmacy.view", module: "pharmacy" },
  { to: "/pharmacy/stock", label: "Stock", icon: Package, perm: "stock.view", module: "pharmacy" },
  { to: "/billing", label: "Billing", icon: Receipt, perm: "billing.view", module: "billing" },
  { to: "/billing/cashier", label: "Cashier", icon: Wallet, perm: "payment.record", module: "billing" },
  {
    to: "/billing/approvals",
    label: "Approvals",
    icon: ClipboardCheck,
    perms: ["refund.approve", "discount.approve"],
    module: "billing",
  },
  { to: "/billing/packages", label: "Packages", icon: Package, perm: "tariff.edit", module: "billing" },
  { to: "/billing/reports", label: "Finance reports", icon: BarChart3, perm: "billing.report", module: "billing" },
  { to: "/complaints", label: "Complaints", icon: Flag, perm: "complaint.manage", module: "records" },
  { to: "/patient-feedback", label: "Visit feedback", icon: Star, perm: "complaint.manage", module: "records" },
  { to: "/data-requests", label: "Data requests", icon: FolderLock, perm: "datarequest.manage", module: "records" },
  { to: "/privacy", label: "Privacy reviews", icon: ShieldCheck, perm: "breakglass.review", module: "audit", badge: true },
  { to: "/audit", label: "Audit trail", icon: ScrollText, perm: "audit.read", module: "audit" },
  { to: "/admin/staff", label: "Staff & roles", icon: UserCog, perm: "staff.invite" },
  { to: "/admin/security", label: "Staff security", icon: KeyRound, perm: "staff.invite" },
  { to: "/workforce", label: "Workforce", icon: UserCheck, exact: true },
  { to: "/workforce/roster", label: "Rosters", icon: CalendarRange, perm: "roster.view" },
  { to: "/workforce/credentials", label: "Credentials", icon: BadgeCheck, perm: "credential.view" },
  { to: "/security", label: "My security", icon: ShieldCheck },
  { to: "/admin/clinics", label: "Clinics", icon: CalendarDays, perm: "clinic.manage", module: "opd" },
  { to: "/flow/setup", label: "Rooms & queues", icon: MonitorPlay, perm: "flow.configure", module: "opd" },
  { to: "/flow/report", label: "Patient flow report", icon: BarChart3, perm: "flow.report", module: "opd" },
  { to: "/admin/branches", label: "Branches", icon: Building2, perm: "branch.manage" },
  { to: "/admin/departments", label: "Departments", icon: Boxes, perm: "department.manage" },
  { to: "/admin/templates", label: "Note templates", icon: FileText, perm: "settings.update" },
  { to: "/admin/portal", label: "Portal rules", icon: Smartphone, perm: "portal.configure", module: "records" },
  { to: "/admin/messages", label: "Message teams", icon: MessageSquare, perm: "portal.configure", module: "records" },
  { to: "/admin/results", label: "Result rules", icon: FlaskConical, perm: "portal.configure", module: "records" },
  { to: "/explanations", label: "Test explanations", icon: ScrollText, perm: "rx.prescribe", module: "emr" },
  { to: "/admin/booking", label: "Online booking", icon: CalendarDays, perm: "portal.configure", module: "opd" },
  { to: "/admin/payments", label: "Online payments", icon: Smartphone, perm: "portal.configure", module: "billing" },
  { to: "/admin/settings", label: "Settings", icon: Settings, perm: "settings.update" },
  { to: "/admin/subscription", label: "Subscription", icon: CreditCard, perm: "tenant.configure" },
];

const PLATFORM_NAV = [
  { to: "/platform", label: "Overview", icon: LayoutGrid, perm: "tenant.read", exact: true },
  { to: "/platform/facilities", label: "Facilities", icon: Building2, perm: "tenant.read" },
  { to: "/platform/plans", label: "Plans & pricing", icon: CreditCard, perm: "tenant.read" },
  {
    to: "/platform/settings",
    label: "Platform settings",
    icon: Settings,
    perm: "tenant.configure",
  },
];

const MODE_KEY = "hos.mode";

function NavLinks({ items, pathname, permissions, pendingReviews, onNavigate }) {
  return (
    <nav className="flex flex-col gap-0.5" aria-label="Main">
      {items.map(({ to, label, icon: Icon, exact, badge }) => {
        const active = exact ? pathname === to : pathname.startsWith(to);
        return (
          <Link
            key={to}
            href={to}
            onClick={onNavigate}
            className={cn(
              "group flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13.5px] transition-colors",
              active ? "bg-white/10 text-white" : "text-white/60 hover:bg-white/5 hover:text-white/90",
            )}
          >
            <Icon
              className={cn("h-4 w-4 shrink-0", active ? "text-[hsl(168_58%_58%)]" : "text-white/40")}
              strokeWidth={1.75}
            />
            <span className="truncate">{label}</span>
            {badge && pendingReviews > 0 && (
              <span className="ml-auto rounded-full bg-[hsl(5_76%_52%)] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-white">
                {pendingReviews}
              </span>
            )}
            {active && !(badge && pendingReviews > 0) && (
              <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[hsl(168_58%_52%)]" />
            )}
          </Link>
        );
      })}
    </nav>
  );
}

function Rail({ ws, items, pathname, mode, onModeChange, onSignOut, onLock, onNavigate }) {
  const platform = mode === "platform";
  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="px-5 pb-6 pt-6">
        <Link href={platform ? "/platform" : "/dashboard"} onClick={onNavigate} aria-label="HospitalOS home">
          <BrandMark />
        </Link>
      </div>

      <div className="mx-5 mb-4 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3">
        <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-white/35">
          {platform ? "Platform" : "Facility"}
        </p>
        <p className="mt-1.5 text-[13px] font-medium leading-tight text-white/85">
          {platform ? "Operator console" : ws?.tenant?.name || "—"}
        </p>
        <p className="mt-1 text-[11px] capitalize text-white/40">
          {platform
            ? "no patient data"
            : `${(ws?.tenant?.facility_type || "").replace(/_/g, " ")} · ${ws?.tenant?.status || "—"}`}
        </p>
      </div>

      {ws?.isPlatformAdmin && (
        <div className="mx-4 mb-4 grid grid-cols-2 gap-1 rounded-lg bg-white/[0.04] p-1">
          {["facility", "platform"].map((option) => (
            <button
              key={option}
              type="button"
              disabled={option === "facility" && !ws?.hasFacility}
              onClick={() => onModeChange(option)}
              className={cn(
                "rounded-md px-2 py-1.5 text-[11px] font-medium capitalize transition-colors disabled:opacity-40",
                mode === option ? "bg-white/10 text-white" : "text-white/50 hover:text-white/80",
              )}
            >
              {option}
            </button>
          ))}
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-2.5">
        <NavLinks
          items={items}
          pathname={pathname}
          permissions={ws?.permissions || []}
          pendingReviews={ws?.pending_reviews || 0}
          onNavigate={onNavigate}
        />
      </div>

      <div className="border-t border-white/10 p-3">
        <div className="flex items-center gap-2.5 rounded-lg px-2 py-2">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/10 font-mono text-[11px] font-medium text-white/80">
            {initials(ws?.staff?.full_name || ws?.user?.email) || "—"}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] font-medium text-white/85">
              {ws?.staff?.full_name || ws?.user?.email || "Signed in"}
            </p>
            <p className="truncate font-mono text-[10px] text-white/35">
              {ws?.staff?.role_label || "No role assigned"}
            </p>
          </div>
          <button
            type="button"
            onClick={onLock}
            className="grid h-7 w-7 place-items-center rounded-md text-white/40 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Lock workspace"
          >
            <Lock className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="grid h-7 w-7 place-items-center rounded-md text-white/40 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Sign out"
          >
            <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AppShell({ children }) {
  const { data: ws } = useWorkspace();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState("facility");
  const { branchId, setBranch } = useWorkingBranch(ws?.branches || []);

  useEffect(() => {
    const saved = window.localStorage.getItem(MODE_KEY);
    if (saved === "platform" || saved === "facility") setMode(saved);
  }, []);

  const changeMode = (next) => {
    setMode(next);
    window.localStorage.setItem(MODE_KEY, next);
  };

  const lock = () => window.dispatchEvent(new Event("hos:lock"));
  const [signingOut, setSigningOut] = useState(false);
  const signOut = () => {
    setOpen(false);
    setSigningOut(true);
  };

  const blocked = ws && ws.provisioned === false;
  // The one page a blocked session may still reach is the page that fixes it.
  const mfaBlocked = !!ws?.mfa?.withheld && pathname !== "/security";
  const permissions = new Set(ws?.permissions || []);
  const platformMode = ws?.isPlatformAdmin && (mode === "platform" || !ws?.hasFacility);
  // A module the plan does not include never appears in the navigation; the
  // server refuses it independently.
  const modules = new Set(ws?.tenant?.modules || []);
  const items = (platformMode ? PLATFORM_NAV : FACILITY_NAV).filter(
    (item) =>
      (!item.perm || permissions.has(item.perm)) &&
      (!item.perms || item.perms.some((perm) => permissions.has(perm))) &&
      (!item.module || modules.has(item.module)),
  );

  const entitlement = ws?.entitlement;
  const notice =
    !platformMode && entitlement?.managed && (entitlement.read_only || entitlement.status === "grace")
      ? {
          danger: !!entitlement.read_only,
          text:
            entitlement.message ||
            "This facility's subscription has lapsed. New clinical activity is blocked; existing records remain available.",
        }
      : null;

  return (
    <SessionGuard workspace={ws}>
      <div className="min-h-screen bg-background">
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] lg:block">
          <Rail
            ws={ws}
            items={items}
            pathname={pathname}
            mode={platformMode ? "platform" : "facility"}
            onModeChange={changeMode}
            onSignOut={signOut}
            onLock={lock}
          />
        </aside>

        <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border bg-background/90 px-4 py-2.5 backdrop-blur lg:pl-[264px]">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <button
                type="button"
                className="grid h-9 w-9 place-items-center rounded-lg border border-border text-foreground lg:hidden"
                aria-label="Open navigation"
              >
                <Menu className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </SheetTrigger>
            <SheetContent side="left" className="w-[268px] border-0 bg-sidebar p-0">
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              <div className="relative h-full">
                <Rail
                  ws={ws}
                  items={items}
                  pathname={pathname}
                  mode={platformMode ? "platform" : "facility"}
                  onModeChange={(next) => {
                    changeMode(next);
                    setOpen(false);
                  }}
                  onSignOut={signOut}
                  onLock={() => {
                    setOpen(false);
                    lock();
                  }}
                  onNavigate={() => setOpen(false)}
                />
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-md text-white/50 hover:bg-white/10 hover:text-white"
                  aria-label="Close navigation"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </SheetContent>
          </Sheet>

          <div className="flex min-w-0 flex-1 items-center gap-3">
            {platformMode ? (
              <span className="truncate font-heading text-[13px] font-semibold">Platform console</span>
            ) : (
              <BranchSwitcher branches={ws?.branches || []} value={branchId} onChange={setBranch} />
            )}
          </div>

          {ws?.tenant?.status === "suspended" && (
            <span className="rounded-full bg-[hsl(var(--critical))]/10 px-2.5 py-1 text-[10.5px] font-medium text-[hsl(var(--critical))]">
              Suspended · read only
            </span>
          )}
          {ws?.tenant?.require_mfa && !ws?.staff?.mfa_enrolled_at && (
            <Link
              href="/security"
              className="hidden rounded-full bg-[hsl(var(--warning))]/10 px-2.5 py-1 text-[10.5px] font-medium text-[hsl(var(--warning))] sm:inline"
            >
              Two-factor setup needed
            </Link>
          )}
        </div>

        {notice && (
          <div
            className={cn(
              "border-b px-4 py-2 lg:pl-[264px]",
              notice.danger
                ? "border-[hsl(var(--critical))]/25 bg-[hsl(var(--critical))]/[0.06]"
                : "border-[hsl(var(--warning))]/25 bg-[hsl(var(--warning))]/[0.06]",
            )}
          >
            <p
              className={cn(
                "text-[11.5px] leading-relaxed",
                notice.danger ? "text-[hsl(var(--critical))]" : "text-[hsl(var(--warning))]",
              )}
            >
              {notice.text}
              {permissions.has("tenant.configure") && (
                <Link href="/admin/settings" className="ml-1 font-medium underline">
                  View plan
                </Link>
              )}
            </p>
          </div>
        )}

        <main className="lg:pl-[248px]">
          {blocked ? (
            <NotProvisioned workspace={ws} />
          ) : mfaBlocked ? (
            <MfaRequired message={ws?.mfa?.message} />
          ) : (
            children
          )}
        </main>
      </div>
      <SignOutDialog open={signingOut} onOpenChange={setSigningOut} />
    </SessionGuard>
  );
}