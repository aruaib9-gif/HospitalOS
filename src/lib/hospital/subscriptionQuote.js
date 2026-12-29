// What a facility pays for its plan. Used by the page that shows the price and
// by the server that charges it, so the two can never differ.
import { MODULE_SEED } from "./modules.js";

export const DEFAULT_VAT_PERCENT = 7.5;
const kobo = (value) => Math.max(0, Math.round(Number(value) || 0));
const nameOf = (code) => MODULE_SEED.find((m) => m.code === code)?.name || code;

/**
 * Prices are for the plan's own period: a year on an annual plan, else a month.
 * price_kobo is that period's price with add-ons and before VAT.
 */
export function subscriptionQuote(plan, addOns = [], months = 1) {
  const periodMonths = plan.billing_period === "annual" ? 12 : 1;
  const extras = [...new Set(addOns)].filter((code) => !(plan.modules || []).includes(code) && kobo(plan.module_prices?.[code]) > 0);
  const priced = [{ description: `${plan.name} plan`, price: kobo(plan.price_kobo) }, ...extras.map((code) => ({ description: `${nameOf(code)} add-on`, price: kobo(plan.module_prices[code]) }))];
  const lines = priced.map(({ description, price }) => {
    const amount = Math.round((price * months) / periodMonths);
    return { description: `${description}, ${months} month${months === 1 ? "" : "s"}`, quantity: months, unit_kobo: Math.round(price / periodMonths), amount_kobo: amount };
  });
  const amount = lines.reduce((sum, l) => sum + l.amount_kobo, 0);
  const vatPercent = plan.vat_percent ?? DEFAULT_VAT_PERCENT;
  const vat = Math.round((amount * vatPercent) / 100);
  return { lines, amount_kobo: amount, vat_percent: vatPercent, vat_kobo: vat, total_kobo: amount + vat, price_kobo: priced.reduce((sum, p) => sum + p.price, 0) };
}
