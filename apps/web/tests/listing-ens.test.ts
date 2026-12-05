import test from "node:test";
import assert from "node:assert/strict";
import { askPriceFrom, usdLabel, usdPrice } from "../lib/listing-ens.ts";

test("askPriceFrom prefers ask_price and falls back to the old price record", () => {
  assert.equal(askPriceFrom({ "eth.buymychat.ask_price": "0.02", "eth.buymychat.price": "0.01" }), "0.02");
  assert.equal(askPriceFrom({ "eth.buymychat.ask_price": " ", "eth.buymychat.price": "0.01" }), "0.01");
  assert.equal(askPriceFrom({}), null);
});

test("usdPrice accepts only the plain decimals the paid route can charge", () => {
  assert.equal(usdPrice("0.01"), 0.01);
  assert.equal(usdPrice(" 0.25 "), 0.25);
  for (const bad of [null, "", "0", "0.00", "0x10", "1e2", "-1", "1,5", "Infinity", "0.123456789"]) assert.equal(usdPrice(bad), null, String(bad));
});

test("usdLabel keeps at least two decimals for the buy panel", () => {
  assert.equal(usdLabel(0.1), "0.10");
  assert.equal(usdLabel(0.005), "0.005");
  assert.equal(usdLabel(null), null);
});
