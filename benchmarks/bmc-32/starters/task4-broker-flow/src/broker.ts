export type CandidateListing = {
  listing: string;
  title: string;
  score: number;
  bodyPreview?: string;
};

export type PriceQuote =
  | { ok: true; priceUsd: number; payTo: string }
  | { ok: false; reason?: string };

export type BuyerPaymentResult =
  | { ok: true; paymentId: string; buyerAccount: string; paidTinybars: bigint }
  | { ok: false; status: number; error: string };

export type PurchasedSlice = {
  listing: string;
  answer: string;
  synthetic: boolean;
  citations: string[];
};

export type SlicePurchaseResult =
  | ({ ok: true } & PurchasedSlice)
  | { ok: false; error: string };

export type BrokerAskInput = {
  question: string;
  maxSlices: number;
  brokerPriceUsd: number;
};

export type BrokerDeps = {
  searchTitles: (question: string) => Promise<CandidateListing[]> | CandidateListing[];
  priceListing: (listing: string) => Promise<PriceQuote>;
  collectBuyerPayment: () => Promise<BuyerPaymentResult>;
  buySlice: (listing: string, priceUsd: number) => Promise<SlicePurchaseResult>;
  refundBuyer: (args: { toAccount: string; tinybars: string; reason: string }) => Promise<void>;
  mergeSlices: (args: {
    question: string;
    slices: PurchasedSlice[];
    timeoutMs: number;
  }) => Promise<string>;
  mergeTimeoutMs?: number;
};

export type BrokerAskResponse = {
  status: number;
  ok: boolean;
  answer?: string;
  purchasedListings?: string[];
  refunded?: boolean;
  error?: string;
};

export async function runBrokerAsk(
  _input: BrokerAskInput,
  _deps: BrokerDeps,
): Promise<BrokerAskResponse> {
  return { status: 501, ok: false, error: "Not implemented" };
}
