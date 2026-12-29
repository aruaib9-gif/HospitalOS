import "server-only";
// Paying online. This starts a checkout and reports how it is going. It never
// marks anything as paid: only the gateway's signed message does (settle.js).
import { defineAction, requireUser } from "@/server/action";
import { getRequest } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, notFound } from "@/server/hospital/access";
import { attemptState } from "@/lib/hospital/accountCore";
import { GATEWAYS, openCheckout, openOwnAccount, paymentChoices } from "@/server/hospital/gateway";
import { openBills, readAccount } from "@/server/portal/account";
import { shapeAccount } from "@/lib/portal/billCore";
import { auditPortal, loadPortal, nowIso, requireFresh, requirePerson } from "@/server/portal/portal";
import { facility } from "@/server/portal/record";

const id = z.string().min(1).max(60);
const MIN_KOBO = 10_000; // ₦100
const MAX_KOBO = 1_000_000_000; // ₦10 million
const HIGH_VALUE_KOBO = 10_000_000; // ₦100,000 and above needs a recent sign-in
const ATTEMPTS_PER_HOUR = 20;
const NO_ONLINE = "This hospital does not take online payments here yet. Please pay at the cashier.";

const refuse = (message) => {
  throw new AccessError(message, "REFUSED", 400);
};

// Long and random, so a reference never says how many payments there are.
const newReference = () => `HP-${[...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase()}`;

// The amount always comes from the bills themselves, never from the browser.
function whatToPay(account, { kind, target, amountKobo }) {
  if (kind === "deposit") return { kind, amount: amountKobo, invoice_ids: [] };
  if (kind === "instalment") {
    const row = account.packages.flatMap((p) => p.instalments).find((i) => i.id === target);
    if (!row || row.state === "paid") refuse("This instalment is already paid.");
    if (row.confirming) refuse("We are still confirming a payment for this instalment. Please wait before you pay again.");
    return { kind, amount: row.left_kobo, invoice_ids: [], instalment_id: row.id };
  }
  const bills = account.bills.filter((b) => b.balance_kobo > 0 && (target === "all" || b.id === target));
  if (!bills.length) refuse("There is nothing to pay on this bill.");
  if (bills.some((b) => b.confirming)) refuse("We are still confirming a payment for this bill. Please wait before you pay again.");
  bills.reverse(); // oldest first
  return { kind, amount: bills.reduce((sum, b) => sum + b.balance_kobo, 0), invoice_ids: bills.flatMap((b) => b.invoice_ids) };
}

export const startPayment = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      patientId: id,
      kind: z.enum(["bills", "deposit", "instalment"]),
      target: z.string().max(60),
      amountKobo: z.number().int().min(0).max(MAX_KOBO),
      method: z.enum(["card", "bank_transfer", "ussd"]),
      provider: z.enum(["paystack", "flutterwave"]),
    }),
  )
  .handler(async ({ data, context }) => {
    const opened = await openBills(context, data.patientId, { live: true });
    const { portal, db, person, own } = opened;
    const { setting, providers } = await paymentChoices(db, person.tenant_id);
    if (!providers.includes(data.provider)) refuse(NO_ONLINE);

    const since = new Date(Date.now() - 3_600_000).toISOString();
    if ((await db.GatewayPayment.count({ payer_id: portal.user.id, received_at: { $gte: since } })) >= ATTEMPTS_PER_HOUR) refuse("Too many payment attempts. Please wait an hour, or pay at the cashier.");

    const { raw, view } = await readAccount(opened);
    const { amount, ...paysFor } = whatToPay(shapeAccount(person, raw, view), data);
    if (amount < MIN_KOBO) refuse("The smallest online payment is ₦100.");
    if (amount > MAX_KOBO) refuse("This is too large to pay online. Please call the hospital.");
    // What was on the screen may be out of date.
    if (data.kind !== "deposit" && data.amountKobo !== amount) refuse("The amount has changed. Go back to Bills and check it again.");
    if (amount >= HIGH_VALUE_KOBO) requireFresh(portal);

    const reference = newReference();
    const place = await facility(db, person.tenant_id);
    const origin = new URL(getRequest().headers.get("origin") || getRequest().url).origin;
    // The page is opened first: if the gateway refuses, nothing is left behind.
    const url = await openCheckout({ provider: data.provider, setting, reference, amountKobo: amount, method: data.method, email: portal.user.email, name: portal.account.display_name || person.name, facility: place.name, returnUrl: `${origin}/portal/payment/${reference}` });
    const row = await db.GatewayPayment.create({ ...own, ...paysFor, invoice_id: paysFor.invoice_ids[0] || "", source: "portal", method: data.method, payer_id: portal.user.id, payer_name: portal.account.display_name || portal.user.email, provider: data.provider, reference, checkout_url: url, amount_kobo: amount, status: "pending", received_at: nowIso(), event_id: "", note: "" });
    await auditPortal(portal, person, { action: "create", resourceType: "GatewayPayment", resourceId: row.id, detail: `Started an online payment of ${(amount / 100).toFixed(2)} NGN, ref ${reference}` });
    return { url };
  });

async function findPayment(context, reference) {
  const portal = await loadPortal(context);
  const row = asList(await portal.db.GatewayPayment.filter({ reference }, { sort: "created_date", limit: 1 }))[0];
  if (!row) throw notFound("Payment");
  const person = await requirePerson(portal, row.patient_id);
  if (person.unverified || person.scope === "appointments") throw notFound("Payment");
  return { portal, db: portal.db, row, person };
}

export const getPayment = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ reference: id }))
  .handler(async ({ data, context }) => {
    const { db, row, person } = await findPayment(context, data.reference);
    const place = await facility(db, person.tenant_id);
    const state = attemptState(row, Date.now());
    return {
      state,
      amount_kobo: state === "paid" ? row.received_kobo : row.amount_kobo,
      reference: row.reference,
      gateway: GATEWAYS[row.provider] || row.provider,
      url: state === "started" && row.payer_id === context.user.id ? row.checkout_url : "",
      receipt: row.receipt_number || "",
      receipt_id: row.id,
      person: { id: person.id, name: person.name },
      phone: place.phone,
    };
  });

// The browser is back from the gateway. This only starts the "confirming" clock.
export const cameBack = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ reference: id, cancelled: z.boolean() }))
  .handler(async ({ data, context }) => {
    const { db, row } = await findPayment(context, data.reference);
    if (row.source !== "portal") return { ok: true };
    await db.GatewayPayment.updateMany({ id: row.id, status: "pending", returned_at: "" }, { $set: data.cancelled ? { status: "cancelled", note: "Stopped by the payer" } : { returned_at: nowIso() } });
    return { ok: true };
  });

export const getOwnAccount = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id }))
  .handler(async ({ data, context }) => {
    const { portal, db, person, own } = await openBills(context, data.patientId, { live: true });
    const { setting, own_accounts: offered } = await paymentChoices(db, person.tenant_id);
    if (!offered) refuse("This hospital does not offer personal account numbers.");
    if (await db.VirtualAccount.count(own)) return { ok: true };
    const made = await openOwnAccount({ setting, patient: await db.Patient.get(person.id) });
    const row = await db.VirtualAccount.create({ ...own, ...made });
    await auditPortal(portal, person, { action: "create", resourceType: "VirtualAccount", resourceId: row.id, detail: "Asked for a personal account number" });
    return { ok: true };
  });
