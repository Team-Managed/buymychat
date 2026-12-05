import { createPublicClient, http, type Address } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";

// What the buyer MCP's tools do (BMC-23, Agent context §7.4, §7.6). Everything is read from our public API and from
// ENS on Sepolia. The API's host comes from broker.buymychat.eth's url record and each listing's endpoints from its
// own url record, so no host is hard-coded. Prices come from each name's ENS records, never from our server alone.

export const BROKER = "broker.buymychat.eth";
export const NAME_SUFFIX = ".buymychat.eth";
export type Product = "ask" | "pack" | "chats";

/** Each product's USD price record. The first one set wins: ask_price falls back to price until BMC-60 rewrites it. */
export const PRICE_KEYS: Record<Product, string[]> = {
  ask: ["eth.buymychat.ask_price", "eth.buymychat.price"],
  pack: ["eth.buymychat.pack_price"],
  chats: ["eth.buymychat.chats_price"],
};
/** A USD price as the ENS records hold it, the same rule as the server's usdToTinybars. */
const USD = /^(\d{1,9})(?:\.(\d{1,8}))?$/;
/** Each search result costs a few ENS reads for its prices, so only the best matches are priced and shown. */
const MAX_RESULTS = 10;

export type Ens = {
  text: (name: string, key: string) => Promise<string | null>;
  address: (name: string) => Promise<Address | null>;
};

export function sepoliaEns(rpcUrl = process.env.SEPOLIA_RPC_URL || undefined): Ens {
  const client = createPublicClient({ chain: sepolia, transport: http(rpcUrl) });
  return {
    text: async (name, key) => (await client.getEnsText({ name: normalize(name), key }))?.trim() || null,
    address: (name) => client.getEnsAddress({ name: normalize(name) }),
  };
}

export type Deps = {
  ens: Ens;
  fetchFn: typeof fetch;
  env: NodeJS.ProcessEnv;
};

type Row = Record<string, unknown>;

/** A listing's name, checked: only <label>.<seller>.buymychat.eth names are sold here. */
export function listingName(listing: string): string {
  const name = normalize(listing.trim());
  if (!name.endsWith(NAME_SUFFIX) || name.split(".").length < 4) {
    throw new Error(`"${listing}" isn't a listing name. Listings look like <label>.<seller>.buymychat.eth; use search to find one.`);
  }
  return name;
}

/** Synthetic (dummy) data is labeled wherever it shows (AGENTS.md). */
const titled = (row: Row) => `${row.synthetic === true ? "[Synthetic] " : ""}${String(row.title ?? "")}`;

export function createBuyer(deps: Deps) {
  let origin: Promise<string> | undefined;

  async function getJson<T = Row>(url: string): Promise<T> {
    const response = await deps.fetchFn(url, { signal: AbortSignal.timeout(30_000) });
    const body = (await response.json().catch(() => ({}))) as Row;
    if (!response.ok) throw new Error(`${url} answered HTTP ${response.status}${body.error ? `: ${String(body.error)}` : ""}`);
    return body as T;
  }

  /** A name's url record: the https endpoint our API serves it at. */
  async function urlRecord(name: string): Promise<string> {
    const url = await deps.ens.text(name, "url");
    if (!url?.startsWith("https://")) throw new Error(`${name} has no https url record in ENS, so there's nowhere to reach it.`);
    return url.replace(/\/+$/, "");
  }

  /** Our API's origin: BUYMYCHAT_API_URL when set, else the host of the Broker's url record. */
  function api(): Promise<string> {
    const fromEnv = deps.env.BUYMYCHAT_API_URL?.trim();
    origin ??= fromEnv ? Promise.resolve(new URL(fromEnv).origin) : urlRecord(BROKER).then((url) => new URL(url).origin);
    origin.catch(() => (origin = undefined)); // a failed ENS read is retried on the next call
    return origin;
  }

  /** The USD price of each product on sale. A missing or malformed price means that product isn't for sale. */
  async function prices(name: string): Promise<Partial<Record<Product, string>>> {
    const found = await Promise.all(
      (Object.keys(PRICE_KEYS) as Product[]).map(async (product) => {
        for (const key of PRICE_KEYS[product]) {
          const value = await deps.ens.text(name, key);
          if (value) return [product, USD.test(value) && Number(value) > 0 ? value : null] as const;
        }
        return [product, null] as const;
      }),
    );
    return Object.fromEntries(found.filter(([, usd]) => usd !== null));
  }

  async function search(query: string, project?: string) {
    const params = new URLSearchParams({ q: query.trim() });
    if (project?.trim()) params.set("project", project.trim().toLowerCase());
    const { listings } = await getJson<{ listings: Row[] }>(`${await api()}/api/listings?${params}`);
    const results = await Promise.all(
      listings.slice(0, MAX_RESULTS).map(async (row) => ({
        listing: String(row.listing),
        title: titled(row),
        seller: row.seller ?? row.owner, // `owner` until BMC-49's rename adds `seller`
        ...(row.project ? { project: row.project } : {}),
        ...(row.synthetic === true ? { synthetic: true } : {}),
        nodes: row.nodeCount,
        pricesUsd: await prices(String(row.listing)),
      })),
    );
    return { results, ...(listings.length > MAX_RESULTS ? { more: listings.length - MAX_RESULTS } : {}) };
  }

  /** The free preview: node titles and edges, never bodies, plus the prices on sale and the free Chats datasheet. */
  async function preview(listing: string) {
    const name = listingName(listing);
    const [body, onSale] = await Promise.all([urlRecord(name).then((url) => getJson(url)), prices(name)]);
    const info = ((body.listing && typeof body.listing === "object" ? body.listing : body.feature) ?? {}) as Row;
    const nodes = Array.isArray(body.nodes) ? (body.nodes as Row[]) : [];
    const edges = Array.isArray(body.edges) ? (body.edges as Row[]) : [];
    return {
      listing: name,
      title: titled(info),
      seller: info.seller ?? info.owner,
      ...(info.project ? { project: info.project } : {}),
      ...(info.synthetic === true ? { synthetic: true } : {}),
      pricesUsd: onSale,
      ...(onSale.chats && body.chats ? { chats: body.chats } : {}),
      nodes: nodes.map((n) => `${n.id} ${n.type}: ${n.title}`),
      edges: edges.map((e) => `${e.src} ${e.type} ${e.dst}`),
    };
  }

  return { api, urlRecord, prices, search, preview };
}
