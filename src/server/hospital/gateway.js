import "server-only";
// Paystack and Flutterwave: their own hosted pages take the card, so no card
// number ever reaches this app. Money settles into the hospital's own
// subaccount, never into the platform's.
import { AccessError, asList } from "@/server/hospital/access";
import { cached } from "@/server/hospital/cache";
import { paystackKey } from "@/server/hospital/payments";

export const GATEWAYS = { paystack: "Paystack", flutterwave: "Flutterwave" };
const FLUTTERWAVE_OPTION = { card: "card", bank_transfer: "banktransfer", ussd: "ussd" };

const secret = (name) => String(process.env[name] || "").trim();
const flutterwaveKey = () => secret("FLUTTERWAVE_SECRET_KEY");
const flutterwaveHash = () => secret("FLUTTERWAVE_WEBHOOK_HASH");

// A gateway whose confirmations could not be checked is not offered at all.
export const gatewayReady = () => ({ paystack: !!paystackKey(), flutterwave: !!flutterwaveKey() && !!flutterwaveHash() });

export const paymentSetting = (db, tenantId) =>
  cached(`payment-setting:${tenantId}`, 30, async () => asList(await db.PaymentSetting.filter({ tenant_id: tenantId }, { sort: "created_date", limit: 1 }))[0] || {});

export async function paymentChoices(db, tenantId) {
  const setting = await paymentSetting(db, tenantId);
  const ready = gatewayReady();
  const providers = setting.online ? Object.keys(GATEWAYS).filter((key) => ready[key] && setting[`${key}_subaccount`]) : [];
  return { setting, providers, own_accounts: !!setting.own_accounts && providers.includes("paystack") };
}

async function call(url, key, body) {
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !(result?.status === true || result?.status === "success")) {
    console.error("payment gateway refused", new URL(url).pathname, response.status, result?.message || "");
    throw new AccessError("The payment page could not be opened. Please try again, or pay at the hospital cashier.", "GATEWAY", 502);
  }
  return result.data;
}

const paystack = (path, body) => call(`https://api.paystack.co${path}`, paystackKey(), body);
const flutterwave = (path, body) => call(`https://api.flutterwave.com/v3${path}`, flutterwaveKey(), body);

export async function openCheckout({ provider, setting, reference, amountKobo, method, email, name, facility, returnUrl }) {
  if (provider === "paystack") {
    const data = await paystack("/transaction/initialize", {
      email,
      amount: amountKobo,
      currency: "NGN",
      reference,
      callback_url: returnUrl,
      channels: [method],
      subaccount: setting.paystack_subaccount,
      bearer: "subaccount",
      metadata: { cancel_action: `${returnUrl}?status=cancelled` },
    });
    return data.authorization_url;
  }
  const data = await flutterwave("/payments", {
    tx_ref: reference,
    amount: amountKobo / 100,
    currency: "NGN",
    redirect_url: returnUrl,
    payment_options: FLUTTERWAVE_OPTION[method],
    customer: { email, name },
    subaccounts: [{ id: setting.flutterwave_subaccount }],
    customizations: { title: facility },
  });
  return data.link;
}

export async function paystackAccountName(code) {
  const data = await paystack(`/subaccount/${encodeURIComponent(code)}`);
  return [data.business_name, data.settlement_bank, data.account_number ? `ending ${String(data.account_number).slice(-4)}` : ""].filter(Boolean).join(", ");
}

// The gateway needs one customer per account number. Families share an email,
// so each patient gets an address of their own that is never written to.
export async function openOwnAccount({ setting, patient }) {
  const customer = await paystack("/customer", { email: `patient-${patient.id}@hospitalos.com.ng`, first_name: patient.given_name, last_name: patient.family_name, phone: patient.phone || "" });
  const account = await paystack("/dedicated_account", { customer: customer.customer_code, preferred_bank: paystackKey().startsWith("sk_test") ? "test-bank" : "wema-bank", subaccount: setting.paystack_subaccount });
  return { provider: "paystack", customer_code: customer.customer_code, account_number: account.account_number, account_name: account.account_name, bank_name: account.bank.name };
}

// ---------------------------------------------------------------------------
// What a signed message says, in one shape for both gateways
// ---------------------------------------------------------------------------

export function readPaystack(data) {
  return {
    provider: "paystack",
    reference: String(data?.reference || ""),
    event_id: `paystack:${data?.id || data?.reference}`,
    amount_kobo: Math.round(Number(data?.amount) || 0),
    currency: data?.currency || "",
    customer_code: [data?.channel, data?.authorization?.channel].includes("dedicated_nuban") ? data?.customer?.customer_code || "" : "",
  };
}

export async function validFlutterwaveHash(given) {
  const expected = flutterwaveHash();
  if (!expected || !given) return false;
  const digest = async (text) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  const [a, b] = await Promise.all([digest(expected), digest(given)]);
  return a.reduce((diff, byte, i) => diff | (byte ^ b[i]), 0) === 0;
}

// Flutterwave's header is a fixed password, not a signature over the message,
// so the figures are fetched from Flutterwave itself and never read from the body.
export async function readFlutterwave(transactionId) {
  const data = await flutterwave(`/transactions/${encodeURIComponent(transactionId)}/verify`);
  return {
    provider: "flutterwave",
    ok: data.status === "successful",
    failed: data.status === "failed",
    reference: String(data.tx_ref || ""),
    event_id: `flutterwave:${data.id}`,
    amount_kobo: Math.round(Number(data.amount) * 100),
    currency: data.currency || "",
  };
}
