// node --test tests/subscription.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { subscriptionQuote } from "../src/lib/hospital/subscriptionQuote.js";

const monthly = { name: "Professional", price_kobo: 35_000_000, billing_period: "monthly", modules: ["lab"], module_prices: { billing: 3_500_000, lab: 999 }, vat_percent: 7.5 };

test("add-ons and VAT are in the price that is shown and charged", () => {
  const quote = subscriptionQuote(monthly, ["billing"], 3);
  assert.equal(quote.amount_kobo, 3 * 38_500_000);
  assert.equal(quote.vat_kobo, 8_662_500);
  assert.equal(quote.total_kobo, quote.amount_kobo + quote.vat_kobo);
  assert.equal(quote.price_kobo, 38_500_000);
});

test("a module that is already in the plan, or free, is not charged", () => {
  assert.equal(subscriptionQuote(monthly, ["lab", "claims"], 1).lines.length, 1);
});

test("an annual price is for the year, not for each month", () => {
  const annual = { ...monthly, billing_period: "annual", price_kobo: 120_000_000 };
  assert.equal(subscriptionQuote(annual, [], 12).amount_kobo, 120_000_000);
  assert.equal(subscriptionQuote(annual, [], 1).amount_kobo, 10_000_000);
});
