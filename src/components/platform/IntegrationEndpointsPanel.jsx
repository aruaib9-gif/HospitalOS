import Panel from "@/components/ui-kit/Panel";
import StatusPill from "@/components/ui-kit/StatusPill";

// Each provider calls its own address. Each is listed here with its own path, body contract and signing
// secret so an operator can never register one in place of the other.
const ENDPOINTS = [
  {
    id: "subscription",
    title: "Paystack",
    path: "/api/public-routes/paystack-webhook",
    secret: "PAYSTACK_SECRET_KEY",
    body: "Raw Paystack event, signed with the x-paystack-signature header.",
    handles: "Patient payments from the portal, and facility subscriptions.",
  },
  {
    id: "flutterwave",
    title: "Flutterwave",
    path: "/api/public-routes/flutterwave-webhook",
    secret: "FLUTTERWAVE_WEBHOOK_HASH",
    body: "Use the same value as the secret hash in Flutterwave. Also needs FLUTTERWAVE_SECRET_KEY. Turn webhook retries on.",
    handles: "Patient payments from the portal.",
  },
  {
    id: "invoice",
    title: "Invoice payment links",
    path: "/api/public-routes/payments-webhook",
    secret: "PAYMENT_LINK_WEBHOOK_SECRET",
    body: "Normalised event: event_id, reference, amount_kobo, status.",
    handles: "Marks a linked patient invoice paid and issues the receipt.",
  },
];

export default function IntegrationEndpointsPanel() {
  return (
    <Panel title="Payment webhooks" meta="3 endpoints" bodyClassName="divide-y divide-border">
      <p className="px-5 py-3 text-[11.5px] leading-relaxed text-muted-foreground">
        Put each address into that provider&apos;s own dashboard. A payment is recorded only when
        the provider calls it.
      </p>
      {ENDPOINTS.map((endpoint) => (
        <div key={endpoint.id} className="space-y-1.5 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone={endpoint.id === "subscription" ? "info" : "primary"}>
              {endpoint.title}
            </StatusPill>
            <code className="font-mono text-[11px] text-foreground">{endpoint.path}</code>
          </div>
          <p className="text-[11.5px] leading-relaxed text-muted-foreground">{endpoint.handles}</p>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Signs with <span className="font-mono text-[10.5px]">{endpoint.secret}</span>. {endpoint.body}
          </p>
        </div>
      ))}
      <p className="px-5 py-3 text-[11px] leading-relaxed text-muted-foreground">
        Secret values live in Secrets, never in the app. If a secret is unset the endpoint
        refuses every event rather than accepting an unsigned one.
      </p>
    </Panel>
  );
}