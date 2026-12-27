import "server-only";
// Where a hospital's online payments go, and whether patients may use them.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, writeAudit } from "@/server/hospital/access";
import { forget } from "@/server/hospital/cache";
import { gatewayReady, paymentSetting, paystackAccountName } from "@/server/hospital/gateway";

const gate = (db, user) => authorize(db, user, { actions: ["portal.configure", "billing.write"] });

export const getPaymentSetup = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await gate(db, context.user);
    forget(`payment-setting:${staff.tenant_id}`);
    const s = await paymentSetting(db, staff.tenant_id);
    return {
      ready: gatewayReady(),
      setting: { online: !!s.online, paystack_subaccount: s.paystack_subaccount || "", paystack_name: s.paystack_name || "", flutterwave_subaccount: s.flutterwave_subaccount || "", own_accounts: !!s.own_accounts },
    };
  });

export const savePaymentSetup = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      online: z.boolean(),
      paystack_subaccount: z.union([z.literal(""), z.string().trim().regex(/^ACCT_\w{6,40}$/, "A Paystack subaccount code starts with ACCT_.")]),
      flutterwave_subaccount: z.union([z.literal(""), z.string().trim().regex(/^RS_\w{6,60}$/, "A Flutterwave subaccount ID starts with RS_.")]),
      own_accounts: z.boolean(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await gate(db, context.user);
    const ready = gatewayReady();
    const usable = (ready.paystack && data.paystack_subaccount) || (ready.flutterwave && data.flutterwave_subaccount);
    if (data.online && !usable) throw new AccessError("Connect at least one gateway with this hospital's subaccount before you turn online payment on.", "REFUSED", 400);
    const before = asList(await db.PaymentSetting.filter({ tenant_id: staff.tenant_id }, { sort: "created_date", limit: 1 }))[0];
    const name = !data.paystack_subaccount ? "" : data.paystack_subaccount === before?.paystack_subaccount && before.paystack_name ? before.paystack_name : ready.paystack ? await paystackAccountName(data.paystack_subaccount) : "";
    const fields = { tenant_id: staff.tenant_id, ...data, paystack_name: name, updated_by_name: staff.full_name };
    const saved = before ? await db.PaymentSetting.update(before.id, fields) : await db.PaymentSetting.create(fields);
    forget(`payment-setting:${staff.tenant_id}`);
    await writeAudit(db, staff, { action: "update", resourceType: "PaymentSetting", resourceId: saved.id, purpose: "online payments", detail: `Online payment ${data.online ? "on" : "off"}. Paystack ${data.paystack_subaccount || "none"}, Flutterwave ${data.flutterwave_subaccount || "none"} (was ${before?.paystack_subaccount || "none"}, ${before?.flutterwave_subaccount || "none"})` });
    return { ok: true };
  });
