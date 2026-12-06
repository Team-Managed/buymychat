import { getSql, handleListings, readRawRecords } from "@buymychat/agents";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { isMember } from "@/lib/api";
import { askPriceFrom, usdPrice } from "@/lib/listing-ens";
import { loadListing, type ListingPage } from "../../l/[name]/listing-data";

// The hosted MCP (BMC-82): find and preview listings from any MCP client, with no install. Free and read-only: it
// never holds a key, never pays and never sees a chat. Buying and selling need the local buymychat-mcp package,
// because payments are signed and chats are redacted on the user's own machine. Stateless: one server per request.

export const maxDuration = 30;

/** Each search result costs a few ENS reads for its prices, so only the best matches are priced and shown. */
const MAX_RESULTS = 10;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

const FREE = "Free and read-only. To buy (Ask, Pack, Chats) or to sell, install the local package: npx -y buymychat-mcp.";

type Row = Record<string, unknown>;

/** Synthetic (dummy) data is labeled wherever it shows (AGENTS.md). */
const titled = (title: unknown, synthetic: boolean) => `${synthetic ? "[Synthetic] " : ""}${String(title ?? "")}`;

/** A tool's reply: the data as JSON text, plus the same data as structured content. */
function reply(data: Row) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }], structuredContent: data };
}

/** A listing that isn't published, in the API's own words (notPublished in @buymychat/agents). */
function refusal(page: Exclude<ListingPage, { state: "published" }>, name: string) {
  const text = page.state === "withdrawn" ? `${name} is withdrawn` : `${name} is not published`;
  return { isError: true, content: [{ type: "text" as const, text }] };
}

/** One listing's USD prices from its ENS records. A missing price means that product isn't for sale. */
async function prices(listing: string) {
  const records = await readRawRecords(listing, ["eth.buymychat.ask_price", "eth.buymychat.price", "eth.buymychat.pack_price", "eth.buymychat.chats_price"]).catch(() => null);
  if (!records) return null; // ENS couldn't be read: nothing is shown as for sale
  return { ask: usdPrice(askPriceFrom(records.texts)), pack: usdPrice(records.texts["eth.buymychat.pack_price"]), chats: usdPrice(records.texts["eth.buymychat.chats_price"]) };
}

function server(): McpServer {
  const mcp = new McpServer({ name: "buymychat-hosted", version: "0.1.0" });
  const listing = z.string().max(255).describe("The listing's ENS name, like x402-hedera-blocky402.kunal.buymychat.eth");

  mcp.registerTool(
    "search",
    {
      description: `Find BuyMyChat listings: what other developers learned with their coding agents, sold by the seller who had the chats. Matches node titles. Each result has its title, seller, project, node count, USD prices and synthetic flag. ${FREE}`,
      inputSchema: {
        q: z.string().max(200).describe("What you're working on, in a few words. Empty lists every listing"),
        seller: z.string().max(255).optional().describe("Only this seller's listings, by their ENS name"),
        project: z.string().max(255).optional().describe("Only this project's listings, by its ENS name"),
      },
    },
    async ({ q, seller, project }) => {
      const result = await handleListings(getSql(), { q, seller, project }, isMember);
      if (result.status !== 200) return { isError: true, content: [{ type: "text" as const, text: String(result.body.error ?? `HTTP ${result.status}`) }] };
      const rows = (result.body.listings as Row[]) ?? [];
      const results = await Promise.all(
        rows.slice(0, MAX_RESULTS).map(async (row) => ({
          listing: row.listing,
          title: titled(row.title, row.synthetic === true),
          seller: row.seller,
          ...(row.project ? { project: row.project } : {}),
          nodes: row.nodeCount,
          pricesUsd: await prices(String(row.listing)),
          synthetic: row.synthetic === true,
        })),
      );
      return reply({ results, ...(rows.length > MAX_RESULTS ? { more: rows.length - MAX_RESULTS } : {}), note: FREE });
    },
  );

  mcp.registerTool(
    "preview",
    {
      description: `A listing's free preview: every node's title and type (decisions, dead ends, fixes, files…), how they connect, its USD prices, and its GitHub repo and links. Never node bodies. ${FREE}`,
      inputSchema: { listing },
    },
    async ({ listing: name }) => {
      const page = await loadListing(name);
      if (page.state !== "published") return refusal(page, name.trim().toLowerCase());
      return reply({
        listing: page.name,
        title: titled(page.title, page.synthetic),
        seller: page.seller,
        ...(page.project ? { project: page.project } : {}),
        synthetic: page.synthetic,
        pricesUsd: page.ens ? page.prices : null,
        nodes: page.graph.nodes.map((node) => `${node.id} ${node.type}: ${node.title}`),
        edges: page.graph.edges.map((edge) => `${edge.src} ${edge.type} ${edge.dst}`),
        github: page.repos.map((repo) => repo.url),
        links: page.links.map(({ label, url }) => ({ label, url })),
        note: FREE,
      });
    },
  );

  return mcp;
}

/** MCP over Streamable HTTP, stateless: each request gets its own server and transport, and no session is kept. */
async function handle(request: Request): Promise<Response> {
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server().connect(transport);
  const response = await transport.handleRequest(request);
  for (const [key, value] of Object.entries(CORS)) response.headers.set(key, value);
  return response;
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: CORS });
}
