import test from "node:test";
import assert from "node:assert/strict";
import { askPriceFrom, changedPrice, usdLabel, usdPrice } from "../lib/listing-ens.ts";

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

test("changedPrice sends only real changes, so Change price never rewrites a live price (BMC-89)", () => {
  assert.equal(changedPrice("0.25", 0.25), undefined);
  assert.equal(changedPrice("0.250", 0.25), undefined);
  assert.equal(changedPrice("0.30", 0.25), "0.30");
  assert.equal(changedPrice("0.05", null), "0.05");
  assert.equal(changedPrice("", 0.25), "", "takes it off sale");
  assert.equal(changedPrice("", null), undefined, "already not for sale");
});
