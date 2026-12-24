import Link from "next/link";
import { ArrowRight, Building2, Boxes, ShieldCheck, UserCog, Users } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import StatusPill from "@/components/ui-kit/StatusPill";

// Shown to a signed-in user whose roles carry no clinical permission: an
// administrative identity never sees a patient chart.
export default function AdminLanding({ workspace }) {
  const permissions = new Set(workspace?.permissions || []);
  const platform = workspace?.isPlatformAdmin && !workspace?.hasFacility;

  const links = [
    { to: "/platform", label: "Platform overview", hint: "Facilities, subscriptions and open work", icon: Building2, perm: "tenant.read" },
    { to: "/platform/facilities", label: "Facilities", hint: "Register, approve and set up facilities", icon: Building2, perm: "tenant.read" },
    { to: "/admin/staff", label: "Staff & roles", hint: "Invite staff and assign roles", icon: UserCog, perm: "staff.invite" },
    { to: "/admin/branches", label: "Branches", hint: "Sites and their details", icon: Building2, perm: "branch.manage" },
    { to: "/admin/departments", label: "Departments", hint: "Clinical and support units", icon: Boxes, perm: "department.manage" },
    { to: "/privacy", label: "Privacy reviews", hint: "Break-glass events to adjudicate", icon: ShieldCheck, perm: "breakglass.review" },
    { to: "/audit", label: "Audit trail", hint: "Every access, with filters", icon: Users, perm: "audit.read" },
  ].filter((link) => permissions.has(link.perm));

  return (
    <div className="mx-auto w-full max-w-[1000px] space-y-6 px-5 py-7">
      <PageHeader
        eyebrow={platform ? "Operator console" : "Administration"}
        title={platform ? "Platform console" : "Administration"}
        description={
          platform
            ? "You hold no facility role, so this account has no clinical access. Register the first facility to begin."
            : "Your roles carry administrative permissions only. Clinical records are not available to this account."
        }
        actions={
          platform ? (
            <Link
              href="/platform"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-[12.5px] font-medium text-primary-foreground hover:bg-primary/90"
            >
              Open console <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
            </Link>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        {(workspace?.roles || []).map((role) => (
          <StatusPill key={role.key} tone="primary">
            {role.name}
          </StatusPill>
        ))}
        {workspace?.pending_reviews > 0 && (
          <StatusPill tone="danger">{workspace.pending_reviews} break-glass review(s) due</StatusPill>
        )}
      </div>

      <Panel title="What you can do">
        {links.length ? (
          <ul>
            {links.map(({ to, label, hint, icon: Icon }) => (
              <li key={to} className="border-b border-border last:border-b-0">
                <Link href={to} className="flex items-center gap-3 px-5 py-3.5 hover:bg-muted/50">
                  <Icon className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.6} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium text-foreground">{label}</span>
                    <span className="block text-[11.5px] text-muted-foreground">{hint}</span>
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-8 text-center text-[12.5px] text-muted-foreground">
            No role has been assigned to this account yet. Ask your facility administrator.
          </p>
        )}
      </Panel>
    </div>
  );
}