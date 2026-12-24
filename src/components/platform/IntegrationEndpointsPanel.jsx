import Panel from "@/components/ui-kit/Panel";
import StatusPill from "@/components/ui-kit/StatusPill";

// The two inbound payment endpoints do different jobs and are deliberately
// separate. Each is listed here with its own path, body contract and signing
// secret so an operator can never register one in place of the other.
const ENDPOINTS = [
  {
    id: "subscription",
    title: "Subscription payments",
    path: "/api/public-routes/paystack-webhook",
    secret: "PAYSTACK_SECRET_KEY",
    body: "Raw Paystack event, signed with the x-paystack-signature header.",
    handles: "charge.success on a facility's platform subscription.",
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
    <Panel title="Payment webhooks" meta="2 endpoints" bodyClassName="divide-y divide-border">
      <p className="px-5 py-3 text-[11.5px] leading-relaxed text-muted-foreground">
        These are not interchangeable. A provider that allows one webhook URL per account
        (Paystack does) should point it at subscription payments; invoice links then need a
        provider that can send the normalised body below.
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
        answers 503 rather than accepting an unsigned event.
      </p>
    </Panel>
  );
}