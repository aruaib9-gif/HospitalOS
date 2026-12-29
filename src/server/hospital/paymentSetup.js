import "server-only";
// Where a hospital's online payments go, and whether patients may use them.
import { after } from "next/server";
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, writeAudit } from "@/server/hospital/access";
import { forget } from "@/server/hospital/cache";
import { bankAccountName, gatewayReady, listBanks, paymentSetting, paystackLive, platformPercent, saveSubaccount } from "@/server/hospital/gateway";
import { getSessionClaims } from "@/server/auth/session";
import { rateLimit } from "@/server/security";
import { mailPayoutChange } from "@/server/portal/mail";

const FRESH_MS = 15 * 60_000;
const BUSY_MS = 60_000;
const nowIso = () => new Date().toISOString();

const gate = (db, user) => authorize(db, user, { actions: ["portal.configure", "billing.write"] });
// Choosing where the money goes is for the hospital's administrators only.
const gatePayout = (db, user) => authorize(db, user, { actions: ["tenant.configure", "billing.write"] });

const isFresh = async () => Date.now() - Number((await getSessionClaims())?.iat || 0) * 1000 < FRESH_MS;

async function requireFresh() {
  if (!(await isFresh())) throw new AccessError("Please sign in again before you change where the money goes.", "CONFIRM_FIRST", 403);
}

const firstSetting = async (db, tenantId) => asList(await db.PaymentSetting.filter({ tenant_id: tenantId }, { sort: "created_date", limit: 1 }))[0] || null;

async function ownSetting(db, tenantId) {
  const found = await firstSetting(db, tenantId);
  if (found) return found;
  await db.PaymentSetting.create({ tenant_id: tenantId });
  return firstSetting(db, tenantId); // The earliest row wins if two were made.
}

async function tellAdministrators(db, staff, tenant, where) {
  const roles = asList(await db.UserRoleAssignment.filter({ tenant_id: staff.tenant_id, role_key: "hospital_admin", is_active: true }, { limit: 50 }));
  const people = roles.length ? asList(await db.StaffProfile.filter({ id: { $in: roles.map((r) => r.staff_id) }, is_active: true }, { limit: 50 })) : [];
  const emails = [...new Set([...people.map((p) => p.user_email), tenant.contact_email].filter(Boolean).map((e) => e.toLowerCase()))];
  const sent = await Promise.allSettled(emails.map((to) => mailPayoutChange(to, { facility: tenant.name, where, by: staff.full_name })));
  for (const s of sent) if (s.status === "rejected") console.error("payout change email not sent", s.reason?.message);
}

export const getPaymentSetup = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, actor } = await gate(db, context.user);
    forget(`payment-setting:${staff.tenant_id}`);
    const s = await paymentSetting(db, staff.tenant_id);
    return {
      ready: gatewayReady(),
      setting: { online: !!s.online, flutterwave_subaccount: s.flutterwave_subaccount || "", own_accounts: !!s.own_accounts },
      bank: s.paystack_subaccount ? { bank: s.bank_name || "", name: s.bank_account_name || s.paystack_name || "", last4: s.bank_last4 || "", set_at: s.bank_set_at || "", set_by: s.bank_set_by_name || "" } : null,
      platform_percent: platformPercent(),
      may_change_payout: actor.permissions.has("tenant.configure"),
      fresh: await isFresh(),
    };
  });

export const getBanks = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    await gatePayout(context.db, context.user);
    return { banks: gatewayReady().paystack ? await listBanks() : [] };
  });

const Account = {
  bankCode: z.string().regex(/^\w{2,12}$/, "Choose a bank."),
  accountNumber: z.string().regex(/^\d{10}$/, "An account number has 10 digits."),
};

export const checkBankAccount = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object(Account))
  .handler(async ({ data, context }) => {
    const { staff } = await gatePayout(context.db, context.user);
    // Otherwise this would be a way to look up anybody's account name.
    await rateLimit(`bank-name:${staff.tenant_id}`, { limit: 20, windowSeconds: 3600 });
    return { name: await bankAccountName(data) };
  });

export const connectBankAccount = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ ...Account, accountName: z.string().min(1).max(200) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, tenant } = await gatePayout(db, context.user);
    await requireFresh();
    if (!gatewayReady().paystack) throw new AccessError("Paystack is not set up on HospitalOS yet.", "REFUSED", 400);
    await rateLimit(`bank-connect:${staff.tenant_id}`, { limit: 10, windowSeconds: 3600 });

    const bank = (await listBanks()).find((b) => b.code === data.bankCode);
    if (!bank) throw new AccessError("Choose a bank from the list.", "REFUSED", 400);
    const name = await bankAccountName(data);
    if (!name || name !== data.accountName) throw new AccessError("The account name has changed. Check the account again.", "REFUSED", 409);

    const setting = await ownSetting(db, staff.tenant_id);
    // Two clicks at once must not make two subaccounts.
    const stale = new Date(Date.now() - BUSY_MS).toISOString();
    const claimed = await db.PaymentSetting.updateMany({ id: setting.id, $or: [{ bank_busy_at: { $in: [null, ""] } }, { bank_busy_at: { $lt: stale } }] }, { $set: { bank_busy_at: nowIso() } });
    if (!claimed.updated) throw new AccessError("This account is already being connected. Wait a moment, then refresh the page.", "BUSY", 409);

    const live = paystackLive();
    const last4 = data.accountNumber.slice(-4);
    try {
      const before = await db.PaymentSetting.get(setting.id);
      // A code made with a test key does not exist for the live key.
      const code = await saveSubaccount({ code: before.paystack_live === !live ? "" : before.paystack_subaccount, tenant, ...data });
      await db.PaymentSetting.update(setting.id, {
        paystack_subaccount: code, paystack_name: name, paystack_live: live,
        bank_code: bank.code, bank_name: bank.name, bank_account_name: name, bank_last4: last4, bank_set_at: nowIso(), bank_set_by_name: staff.full_name,
        updated_by_name: staff.full_name,
      });
      forget(`payment-setting:${staff.tenant_id}`);
      const was = before.paystack_subaccount ? `${before.bank_name || before.paystack_name || "an earlier account"} ${before.bank_last4 ? `ending ${before.bank_last4}` : ""}`.trim() : "none";
      await writeAudit(db, staff, { action: before.paystack_subaccount ? "update" : "create", resourceType: "PaymentSetting", resourceId: setting.id, purpose: "online payments", detail: `Patient payments go to ${bank.name} ending ${last4}, ${name}. Subaccount ${code} (was ${was})` });
    } finally {
      await db.PaymentSetting.update(setting.id, { bank_busy_at: "" });
    }
    after(tellAdministrators(db, staff, tenant, `${name}, ${bank.name}, ending ${last4}`));
    return { ok: true };
  });

export const savePaymentSetup = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      online: z.boolean(),
      flutterwave_subaccount: z.union([z.literal(""), z.string().trim().regex(/^RS_\w{6,60}$/, "A Flutterwave subaccount ID starts with RS_.")]),
      own_accounts: z.boolean(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, tenant } = await gate(db, context.user);
    const before = await ownSetting(db, staff.tenant_id);
    const moved = data.flutterwave_subaccount !== (before.flutterwave_subaccount || "");
    if (moved) {
      await gatePayout(db, context.user);
      await requireFresh();
    }
    const ready = gatewayReady();
    const usable = (ready.paystack && before.paystack_subaccount) || (ready.flutterwave && data.flutterwave_subaccount);
    if (data.online && !usable) throw new AccessError("Connect the hospital's bank account before you turn online payment on.", "REFUSED", 400);
    await db.PaymentSetting.update(before.id, { ...data, updated_by_name: staff.full_name });
    forget(`payment-setting:${staff.tenant_id}`);
    await writeAudit(db, staff, { action: "update", resourceType: "PaymentSetting", resourceId: before.id, purpose: "online payments", detail: `Online payment ${data.online ? "on" : "off"}. Paystack ${before.paystack_subaccount || "none"}, Flutterwave ${data.flutterwave_subaccount || "none"} (was ${before.flutterwave_subaccount || "none"})` });
    if (moved && data.flutterwave_subaccount) after(tellAdministrators(db, staff, tenant, `Flutterwave subaccount ${data.flutterwave_subaccount}`));
    return { ok: true };
  });
