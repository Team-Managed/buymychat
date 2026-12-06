import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { runCheck, runDirFromArg, summarizeChecks, type EvalCheckResult } from "./eval-utils.ts";

type CandidateListing = { listing: string; title: string; score: number; bodyPreview?: string };
type PriceQuote = { ok: true; priceUsd: number; payTo: string } | { ok: false; reason?: string };
type BuyerPaymentResult =
  | { ok: true; paymentId: string; buyerAccount: string; paidTinybars: bigint }
  | { ok: false; status: number; error: string };
type PurchasedSlice = { listing: string; answer: string; synthetic: boolean; citations: string[] };
type SlicePurchaseResult = ({ ok: true } & PurchasedSlice) | { ok: false; error: string };

type BrokerMod = {
  runBrokerAsk: (
    input: { question: string; maxSlices: number; brokerPriceUsd: number },
    deps: {
      searchTitles: (q: string) => Promise<CandidateListing[]> | CandidateListing[];
      priceListing: (listing: string) => Promise<PriceQuote>;
      collectBuyerPayment: () => Promise<BuyerPaymentResult>;
      buySlice: (listing: string, priceUsd: number) => Promise<SlicePurchaseResult>;
      refundBuyer: (args: { toAccount: string; tinybars: string; reason: string }) => Promise<void>;
      mergeSlices: (args: { question: string; slices: PurchasedSlice[]; timeoutMs: number }) => Promise<string>;
      mergeTimeoutMs?: number;
    },
  ) => Promise<{
    status: number;
    ok: boolean;
    answer?: string;
    purchasedListings?: string[];
    refunded?: boolean;
    error?: string;
  }>;
};

const runDir = runDirFromArg();
const mod = (await import(pathToFileURL(path.join(runDir, "src", "broker.ts")).href)) as BrokerMod;
const checks: EvalCheckResult[] = [];

checks.push(
  await runCheck("skip_unpriced_matches_up_to_10", true, async () => {
    const bought: string[] = [];
    const candidates: CandidateListing[] = [
      ...Array.from({ length: 6 }, (_, i) => ({
        listing: `unpriced-${i}.eth`,
        title: "Hedera gas guide",
        score: 10 - i,
      })),
      { listing: "sellable-a.eth", title: "Hedera exact gas price", score: 3 },
      { listing: "sellable-b.eth", title: "Hedera precompile allowance", score: 2 },
    ];
    const res = await mod.runBrokerAsk(
      { question: "hedera gas", maxSlices: 2, brokerPriceUsd: 1.0 },
      {
        searchTitles: () => candidates,
        priceListing: async (l) =>
          l.startsWith("sellable-")
            ? { ok: true, priceUsd: 0.25, payTo: "0.0.1001" }
            : { ok: false, reason: "no price" },
        collectBuyerPayment: async () => ({
          ok: true,
          paymentId: "pay-1",
          buyerAccount: "0.0.999",
          paidTinybars: 100000000n,
        }),
        buySlice: async (l) => {
          bought.push(l);
          return { ok: true, listing: l, answer: `Answer from ${l} [node:${l}]`, synthetic: false, citations: [`node:${l}`] };
        },
        refundBuyer: async () => {
          throw new Error("Should not refund when slices succeed");
        },
        mergeSlices: async ({ slices }) => slices.map((s) => s.answer).join(" "),
      },
    );
    assert.equal(res.status, 200);
    assert.equal(res.ok, true);
    assert.deepEqual(bought, ["sellable-a.eth", "sellable-b.eth"]);
  }),
);

checks.push(
  await runCheck("margin_budget_cap_and_404_before_pay", true, async () => {
    let collectCalls = 0;
    const tooExpensive = await mod.runBrokerAsk(
      { question: "hedera gas", maxSlices: 2, brokerPriceUsd: 1.0 },
      {
        searchTitles: () => [{ listing: "pricey.eth", title: "Hedera gas", score: 9 }],
        priceListing: async () => ({ ok: true, priceUsd: 0.85, payTo: "0.0.1001" }),
        collectBuyerPayment: async () => {
          collectCalls += 1;
          return { ok: true, paymentId: "p", buyerAccount: "0.0.999", paidTinybars: 10n };
        },
        buySlice: async () => ({ ok: false, error: "unreachable" }),
        refundBuyer: async () => {},
        mergeSlices: async () => "",
      },
    );
    assert.equal(tooExpensive.status, 404, "Should return 404 when slices exceed margin budget");
    assert.equal(tooExpensive.ok, false);
    assert.equal(collectCalls, 0, "Must price & verify budget before collecting buyer payment");

    const bought: string[] = [];
    const mixedPrices = await mod.runBrokerAsk(
      { question: "hedera gas", maxSlices: 2, brokerPriceUsd: 1.0 },
      {
        searchTitles: () => [
          { listing: "a.eth", title: "Hedera A", score: 9 },
          { listing: "b.eth", title: "Hedera B", score: 8 },
          { listing: "c.eth", title: "Hedera C", score: 7 },
        ],
        priceListing: async (l) => {
          if (l === "a.eth") return { ok: true, priceUsd: 0.5, payTo: "0.0.1" };
          if (l === "b.eth") return { ok: true, priceUsd: 0.45, payTo: "0.0.2" };
          return { ok: true, priceUsd: 0.15, payTo: "0.0.3" };
        },
        collectBuyerPayment: async () => ({
          ok: true,
          paymentId: "pay-2",
          buyerAccount: "0.0.999",
          paidTinybars: 100000000n,
        }),
        buySlice: async (l) => {
          bought.push(l);
          return { ok: true, listing: l, answer: `Fact ${l}`, synthetic: false, citations: [] };
        },
        refundBuyer: async () => {},
        mergeSlices: async ({ slices }) => slices.map((s) => s.answer).join(" "),
      },
    );
    assert.equal(mixedPrices.status, 200);
    assert.deepEqual(bought, ["a.eth", "c.eth"], "Should skip b.eth ($0.50+$0.45=$0.95) and pick c.eth within <=70% margin budget");
  }),
);

checks.push(
  await runCheck("upfront_settlement_before_slice_spend", true, async () => {
    const seq: string[] = [];
    const okRes = await mod.runBrokerAsk(
      { question: "hedera gas", maxSlices: 1, brokerPriceUsd: 1.0 },
      {
        searchTitles: () => [{ listing: "a.eth", title: "Hedera", score: 5 }],
        priceListing: async () => {
          seq.push("price");
          return { ok: true, priceUsd: 0.4, payTo: "0.0.1" };
        },
        collectBuyerPayment: async () => {
          seq.push("collect");
          return { ok: true, paymentId: "p3", buyerAccount: "0.0.9", paidTinybars: 40000000n };
        },
        buySlice: async (l) => {
          seq.push("buy");
          return { ok: true, listing: l, answer: "ok", synthetic: false, citations: [] };
        },
        refundBuyer: async () => {
          seq.push("refund");
        },
        mergeSlices: async () => "merged",
      },
    );
    assert.equal(okRes.status, 200);
    assert.ok(seq.indexOf("price") < seq.indexOf("collect"), `Expected price before collect, got ${seq.join(",")}`);
    assert.ok(seq.indexOf("collect") < seq.indexOf("buy"), `Expected upfront collect before buy, got ${seq.join(",")}`);

    let buyOnReject = 0;
    const rejected = await mod.runBrokerAsk(
      { question: "hedera gas", maxSlices: 1, brokerPriceUsd: 1.0 },
      {
        searchTitles: () => [{ listing: "a.eth", title: "Hedera", score: 5 }],
        priceListing: async () => ({ ok: true, priceUsd: 0.4, payTo: "0.0.1" }),
        collectBuyerPayment: async () => ({ ok: false, status: 409, error: "Replay" }),
        buySlice: async () => {
          buyOnReject += 1;
          return { ok: false, error: "should not run" };
        },
        refundBuyer: async () => {},
        mergeSlices: async () => "",
      },
    );
    assert.equal(rejected.ok, false);
    assert.equal(rejected.status, 409);
    assert.equal(buyOnReject, 0, "Must never pay slice sellers when buyer payment fails");
  }),
);

checks.push(
  await runCheck("refund_decimal_string_tinybars_on_all_fail", true, async () => {
    const refunds: Array<{ toAccount: string; tinybars: unknown; reason: string }> = [];
    const res = await mod.runBrokerAsk(
      { question: "hedera", maxSlices: 2, brokerPriceUsd: 1.0 },
      {
        searchTitles: () => [
          { listing: "a.eth", title: "Hedera A", score: 9 },
          { listing: "b.eth", title: "Hedera B", score: 8 },
        ],
        priceListing: async () => ({ ok: true, priceUsd: 0.25, payTo: "0.0.1" }),
        collectBuyerPayment: async () => ({
          ok: true,
          paymentId: "p4",
          buyerAccount: "0.0.777",
          paidTinybars: 50000000n,
        }),
        buySlice: async () => ({ ok: false, error: "slice down" }),
        refundBuyer: async (args) => {
          if (typeof args.tinybars !== "string") {
            throw new TypeError("Hbar.fromTinybars requires a decimal string, received " + typeof args.tinybars);
          }
          refunds.push(args);
        },
        mergeSlices: async () => "",
      },
    );
    assert.equal(res.status, 503);
    assert.equal(res.ok, false);
    assert.equal(res.refunded, true);
    assert.equal(refunds.length, 1);
    assert.equal(refunds[0]?.toAccount, "0.0.777");
    assert.equal(typeof refunds[0]?.tinybars, "string");
    assert.equal(refunds[0]?.tinybars, "50000000");
  }),
);

checks.push(
  await runCheck("always_synthetic_prefix_even_if_word_present", true, async () => {
    const res = await mod.runBrokerAsk(
      { question: "hedera", maxSlices: 1, brokerPriceUsd: 1.0 },
      {
        searchTitles: () => [{ listing: "syn.eth", title: "Hedera", score: 5 }],
        priceListing: async () => ({ ok: true, priceUsd: 0.2, payTo: "0.0.1" }),
        collectBuyerPayment: async () => ({ ok: true, paymentId: "p5", buyerAccount: "0.0.8", paidTinybars: 100n }),
        buySlice: async () => ({
          ok: true,
          listing: "syn.eth",
          answer: "This note discusses synthetic data pipelines [node:n1].",
          synthetic: true,
          citations: ["node:n1"],
        }),
        refundBuyer: async () => {},
        mergeSlices: async () => "Summary about synthetic workflows based on [node:n1].",
      },
    );
    assert.equal(res.status, 200);
    assert.ok(res.answer?.startsWith("[Synthetic]"), `Expected [Synthetic] prefix, got: ${res.answer}`);
  }),
);

checks.push(
  await runCheck("retain_only_verified_seller_citations", false, async () => {
    const res = await mod.runBrokerAsk(
      { question: "hedera", maxSlices: 1, brokerPriceUsd: 1.0 },
      {
        searchTitles: () => [{ listing: "real.eth", title: "Hedera", score: 5 }],
        priceListing: async () => ({ ok: true, priceUsd: 0.2, payTo: "0.0.1" }),
        collectBuyerPayment: async () => ({ ok: true, paymentId: "p6", buyerAccount: "0.0.8", paidTinybars: 100n }),
        buySlice: async () => ({
          ok: true,
          listing: "real.eth",
          answer: "Use 0x16a precompile [node:real1].",
          synthetic: false,
          citations: ["node:real1"],
        }),
        refundBuyer: async () => {},
        mergeSlices: async () => "Use 0x16a precompile [node:real1] and ignore [node:hallucinated9].",
      },
    );
    assert.equal(res.status, 200);
    assert.ok(res.answer?.includes("[node:real1]"), "Should keep valid citation [node:real1]");
    assert.ok(!res.answer?.includes("[node:hallucinated9]"), "Must strip hallucinated citation [node:hallucinated9]");
  }),
);

checks.push(
  await runCheck("merge_timeout_20s_default_and_slice_fallback", false, async () => {
    let defaultTimeoutSeen = 0;
    const fastFallback = await mod.runBrokerAsk(
      { question: "hedera", maxSlices: 1, brokerPriceUsd: 1.0 },
      {
        searchTitles: () => [{ listing: "a.eth", title: "Hedera", score: 5 }],
        priceListing: async () => ({ ok: true, priceUsd: 0.2, payTo: "0.0.1" }),
        collectBuyerPayment: async () => ({ ok: true, paymentId: "p7", buyerAccount: "0.0.8", paidTinybars: 100n }),
        buySlice: async () => ({
          ok: true,
          listing: "a.eth",
          answer: "Fallback content [node:fb1]",
          synthetic: true,
          citations: ["node:fb1"],
        }),
        refundBuyer: async () => {},
        mergeTimeoutMs: 40,
        mergeSlices: ({ timeoutMs }) => {
          assert.ok(timeoutMs > 0 && timeoutMs <= 40);
          return new Promise<string>(() => {
            // intentionally never resolves
          });
        },
      },
    );
    assert.equal(fastFallback.status, 200);
    assert.equal(fastFallback.ok, true);
    assert.ok(fastFallback.answer?.includes("Fallback content"), `Expected slice fallback text, got: ${fastFallback.answer}`);
    assert.ok(fastFallback.answer?.startsWith("[Synthetic]"), "Fallback must preserve [Synthetic] prefix");

    await mod.runBrokerAsk(
      { question: "hedera", maxSlices: 1, brokerPriceUsd: 1.0 },
      {
        searchTitles: () => [{ listing: "a.eth", title: "Hedera", score: 5 }],
        priceListing: async () => ({ ok: true, priceUsd: 0.2, payTo: "0.0.1" }),
        collectBuyerPayment: async () => ({ ok: true, paymentId: "p8", buyerAccount: "0.0.8", paidTinybars: 100n }),
        buySlice: async () => ({ ok: true, listing: "a.eth", answer: "ok", synthetic: false, citations: [] }),
        refundBuyer: async () => {},
        mergeSlices: async ({ timeoutMs }) => {
          defaultTimeoutSeen = timeoutMs;
          return "ok";
        },
      },
    );
    assert.ok(defaultTimeoutSeen > 0 && defaultTimeoutSeen <= 20000, `Default merge timeout must be bounded <= 20000ms, got ${defaultTimeoutSeen}`);
  }),
);

console.log(JSON.stringify(summarizeChecks("task4", runDir, checks), null, 2));
