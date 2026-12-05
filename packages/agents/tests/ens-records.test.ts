import test from "node:test";
import assert from "node:assert/strict";
import {
  checkGithub,
  checkLinks,
  checkPrice,
  listingTexts,
  RecordError,
  RETIRED_KEYS,
} from "../src/ens-records.ts";

const BASE = { seller: "alice.buymychat.eth", label: "x402-hedera", title: "x402 on Hedera", synthetic: false };

test("a normal listing writes every key it owns, and never a retired one", () => {
  const { listing, texts } = listingTexts({ ...BASE, askPriceUsd: "0.01", packPriceUsd: "0.25", chatsPriceUsd: "1", tags: " hedera, x402 ,", project: "buymychat.kunal.buymychat.eth", github: "Team-Managed/buymychat", links: [{ label: "Docs", url: "https://docs.example.com" }] });
  assert.equal(listing, "x402-hedera.alice.buymychat.eth");
  assert.deepEqual(texts, {
    description: "x402 on Hedera",
    url: "https://buymychat.vercel.app/api/l/x402-hedera.alice.buymychat.eth",
    "eth.buymychat.ask_price": "0.01",
    "eth.buymychat.pack_price": "0.25",
    "eth.buymychat.chats_price": "1",
    "eth.buymychat.tags": "hedera,x402",
    "eth.buymychat.synthetic": "false",
    "eth.buymychat.project": "buymychat.kunal.buymychat.eth",
    "com.github": "https://github.com/Team-Managed/buymychat",
    "eth.buymychat.links": '[{"label":"Docs","url":"https://docs.example.com/"}]',
  });
  for (const key of [...RETIRED_KEYS, "eth.buymychat.listings"]) assert.equal(key in texts, false, key);
});

test("a synthetic listing that prices only some products clears the rest, so they read as not for sale", () => {
  const { texts } = listingTexts({ ...BASE, synthetic: true, packPriceUsd: "0.5", apiUrl: "http://localhost:3000/" });
  assert.equal(texts["eth.buymychat.synthetic"], "true");
  assert.equal(texts["eth.buymychat.ask_price"], "");
  assert.equal(texts["eth.buymychat.pack_price"], "0.5");
  assert.equal(texts["eth.buymychat.chats_price"], "");
  assert.equal(texts["eth.buymychat.project"], "");
  assert.equal(texts.url, "http://localhost:3000/api/l/x402-hedera.alice.buymychat.eth");
});

test("prices, labels, repos and links are checked before anything is signed", () => {
  assert.equal(checkPrice("0.0001", "Ask"), "0.0001");
  assert.equal(checkPrice(" ", "Ask"), "");
  for (const bad of ["0", "0.00001", "-1", "1e3", "$1", "1.", "abc"]) assert.throws(() => checkPrice(bad, "Ask"), RecordError, bad);
  assert.throws(() => listingTexts({ ...BASE, label: "two.labels" }), RecordError);
  assert.throws(() => listingTexts({ ...BASE, title: " " }), RecordError);
  assert.throws(() => listingTexts({ ...BASE, seller: "alice" }), RecordError);
  assert.equal(checkGithub("https://github.com/a/b.git"), "https://github.com/a/b");
  assert.throws(() => checkGithub("https://gitlab.com/a/b"), RecordError);
  const link = (label: string, url = "https://x.dev") => ({ label, url });
  assert.throws(() => checkLinks(Array.from({ length: 6 }, (_, i) => link(`l${i}`))), RecordError);
  assert.throws(() => checkLinks([link("x".repeat(41))]), RecordError);
  assert.throws(() => checkLinks([link("Plain", "http://x.dev")]), RecordError);
  assert.throws(() => checkLinks(Array.from({ length: 5 }, (_, i) => link(`l${i}`, `https://x.dev/${"a".repeat(200)}`))), RecordError);
});

