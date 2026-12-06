#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { createBuyer, deviceName, sepoliaEns } from "./buyer.ts";
import { registerChatsTools } from "./chats-tools.ts";
import { createSeller } from "./seller.ts";

// The buyer MCP (BMC-23, Agent context §7.6): find, preview, ask and buy BuyMyChat listings from any MCP client.
// It is a device (§7.15): its own key in ~/.config/buymychat/mcp.json (or <BUYMYCHAT_DEVICE>.json) and its own pocket
// on Hedera testnet. stdout carries the MCP protocol, so nothing in this process may print to it: log to stderr only.

const server = new McpServer({ name: "buymychat", version: "0.1.0" });
const deps = { ens: sepoliaEns(), fetchFn: fetch, env: process.env, deviceName: deviceName(process.env) };
const buyer = createBuyer(deps);
const seller = createSeller(deps, buyer);

/** A tool's reply: plain text for messages, JSON text plus structured content for data, and the error's own words when it fails. */
async function reply(run: () => Promise<unknown>) {
  try {
    const result = await run();
    if (typeof result === "string") return { content: [{ type: "text" as const, text: result }] };
    return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], structuredContent: result as Record<string, unknown> };
  } catch (error) {
    return { isError: true, content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }] };
  }
}

const listing = z.string().describe("The listing's ENS name, like x402-hedera-blocky402.kunal.buymychat.eth");

server.registerTool(
  "search",
  {
    description: "Find BuyMyChat listings: knowledge from other developers' coding-agent chats, matched by node titles. Free. Each result shows its seller, its project when it has one, and the USD price of each product on sale (ask, pack, chats).",
    inputSchema: {
      query: z.string().max(200).describe("What you're working on, in a few words. Empty lists every listing."),
      project: z.string().optional().describe("Only listings in this project, by its ENS name"),
    },
  },
  ({ query, project }) => reply(() => buyer.search(query, project)),
);

server.registerTool(
  "preview",
  {
    description: "A listing's free preview: every node's title and type (decisions, dead ends, fixes, files…), how they connect, the prices on sale, and the free Chats datasheet when Chats is on sale. Never node bodies.",
    inputSchema: { listing },
  },
  ({ listing }) => reply(() => buyer.preview(listing)),
);

server.registerTool(
  "connect",
  {
    description: "Onboard this MCP in MetaMask on a local page: approve this device (one signature) and, to buy, top up its pocket (skip it to only sell). Buying needs no name. Selling needs the user's own <label>.buymychat.eth: pass claimLabel to claim a free one, or name if they already have one. With neither, the device connects for the wallet alone and picks up the wallet's name if it already has one. To onboard a seller, ask the user for a label and pass claimLabel.",
    inputSchema: {
      name: z.string().optional().describe("The user's existing <label>.buymychat.eth name (a returning seller on a new device)"),
      claimLabel: z.string().optional().describe("Claim <claimLabel>.buymychat.eth for free first. Needed only to sell"),
    },
  },
  ({ name, claimLabel }) => reply(() => buyer.connect(name, claimLabel)),
);

server.registerTool(
  "ask",
  {
    description: "Ask one question, paid from this device's pocket. The Broker finds the listings that cover it, buys an answer from each (paying their sellers), and merges them into one cited answer. Listings sell Asks only through the Broker, so there's no listing input: to get one listing's knowledge, buy its Pack. The price comes from ENS and is checked before paying.",
    inputSchema: {
      question: z.string().describe("At most 2,000 characters"),
    },
  },
  ({ question }) => reply(() => buyer.ask(question)),
);

const agent = z.enum(["claude-code", "codex", "antigravity"]).optional().describe("The coding agent to install a Pack for. Default: claude-code when the project has a .claude folder, else codex (AGENTS.md)");
const product = z.enum(["pack", "chats"]).describe("pack: all of the listing's nodes as Markdown and JSON. chats: the redacted full chats behind it, as JSONL.");

server.registerTool(
  "buy",
  {
    description: "Buy a listing's Pack or Chats from this device's pocket. A Pack is installed for the buyer's coding agent: a Claude Code skill in .claude/skills/, or .buymychat/packs/ with a pointer in AGENTS.md. Chats are saved to .buymychat/chats/. Returns the saved path, not the content. A wallet that already bought it gets it again for free. The price comes from ENS, is checked before paying, and counts against this session's spend cap.",
    inputSchema: { listing, product, agent },
  },
  ({ listing, product, agent }) => reply(() => buyer.buy(listing, product, agent)),
);

server.registerTool(
  "download",
  {
    description: "Download a Pack or Chats again, free, at its current version, from any device of the wallet that bought it. A Pack is installed the same way as by buy.",
    inputSchema: { listing, product, agent },
  },
  ({ listing, product, agent }) => reply(() => buyer.download(listing, product, agent)),
);

server.registerTool(
  "purchases",
  { description: "Everything this wallet bought, from any of its devices. Each Pack and Chats can be downloaded again for free; Asks can't." },
  () => reply(() => buyer.purchases()),
);

server.registerTool(
  "balance",
  { description: "This device's pocket on Hedera testnet: its HBAR balance, its refill budget, and how to top it up." },
  () => reply(() => buyer.balance()),
);

server.registerTool(
  "status",
  { description: "Onboarding status: your <label>.buymychat.eth name, this device and until when it's approved, its pocket's HBAR balance and refill budget, and this session's spend cap. Free." },
  () => reply(() => buyer.status()),
);

server.registerTool(
  "topup",
  {
    description: "Top up this device's pocket with HBAR (Hedera testnet). With hbar, it moves that much from the refill budget the owner set in MetaMask, signed by this device with no popup, so the agent can keep buying on its own; it refuses more than the budget holds, and it never changes this session's spend cap. Without hbar, it returns a local link where the user funds the pocket (or sets a budget) in MetaMask: show the link and the code to the user. Needs a connected device.",
    inputSchema: { hbar: z.number().positive().max(1000).optional().describe("HBAR to move from the refill budget into the pocket, like 2") },
  },
  ({ hbar }) => reply(() => buyer.topup(hbar)),
);

// Seller tools (BMC-65). A listing is named by its label here: the seller's name is this device's.
const label = z.string().describe("The listing's label: its permanent id and the first part of its ENS name <label>.<your name>, like x402-hedera-payments");

server.registerTool(
  "import",
  {
    description: "Import the seller's chats into a listing: each chat is read and redacted on this machine, then the model extracts its nodes (decisions, dead ends, fixes, files) as proposed drafts for review. Without chats it lists this project's chats, each with a short title (the coding agent's own title or the first message, redacted on this machine), and imports nothing: show them and ask the user which ones belong in the listing. Only this project's chats (this repo, its git worktrees and subfolders) unless the user names another folder. Costs model calls; takes about a minute per chat.",
    inputSchema: {
      listing: label,
      title: z.string().max(120).optional().describe("The listing's title. Needed for a new listing; on an existing one it renames the title"),
      chats: z.array(z.string()).max(20).optional().describe("The chat ids to import, as listed by import without chats"),
      folder: z.string().optional().describe("Another project folder to read chats from, only when the user names it"),
      source: z.enum(["claude-code", "codex", "antigravity"]).optional().describe("Only this coding agent's chats. Leave it out for Claude Code's and Codex's together; Antigravity only when the user asks"),
    },
  },
  ({ listing, title, chats, folder, source }) => reply(() => seller.importChats(listing, title, chats, folder, source)),
);

server.registerTool(
  "review_list",
  {
    description: "Review step. Without a listing: the seller's draft listings with how many nodes are proposed, approved and rejected. With a listing: its next proposed nodes, each with its body and the chat quotes that would be published with it. Show these to the user before anything is approved.",
    inputSchema: { listing: label.optional() },
  },
  ({ listing }) => reply(() => seller.reviewList(listing)),
);

server.registerTool(
  "review_set",
  {
    description: "Approve or reject a listing's nodes by id. Only approve nodes the user has seen (with their quotes) and said yes to: approval is what lets them be published. The listing's own node (its id is the label) must be approved too. A node id that isn't in the listing changes nothing.",
    inputSchema: {
      listing: label,
      nodeIds: z.array(z.string()).min(1).max(200),
      status: z.enum(["approved", "rejected"]),
    },
  },
  ({ listing, nodeIds, status }) => reply(() => seller.reviewSet(listing, nodeIds, status)),
);

server.registerTool(
  "review_move",
  {
    description: "Move nodes to another of the seller's draft listings. A chat is imported once; when it covers more than one feature or fix, its nodes go to the listing each belongs to. Status and quotes move with them. Chats and a listing's own node don't move.",
    inputSchema: {
      nodeIds: z.array(z.string()).min(1).max(200),
      to: label.describe("The label of the listing to move them to; it must exist already"),
    },
  },
  ({ nodeIds, to }) => reply(() => seller.reviewMove(nodeIds, to)),
);

const usd = (product: string) => z.string().optional().describe(`USD per ${product}, like 0.05. In publish, leave it out and ${product} isn't for sale; in price, leave it out to keep the current price, or pass "" to stop selling it`);
const prices = { askPrice: usd("Ask (one answered question)"), packPrice: usd("Pack (all nodes as one file)"), chatsPrice: usd("Chats (the redacted full chats)") };
const extras = {
  github: z.string().optional().describe("The GitHub repo, as owner/repo or its URL"),
  links: z.array(z.object({ label: z.string().max(40), url: z.string() })).max(5).optional().describe("Up to 5 more https links, like docs or a demo"),
};

server.registerTool(
  "publish",
  {
    description: "Publish a listing's approved nodes to BuyMyChat, signed by this device, then return the MetaMask link that writes its ENS records (prices, tags, links) from the seller's wallet. Every sale pays the seller's own <label>.buymychat.eth name. A missing price means that product isn't for sale. Publishing replaces the whole listing: if the published listing has nodes this draft lacks, it stops and returns a warning; ask the user, and only on their yes call again with replace: true.",
    inputSchema: {
      listing: label,
      project: z.string().optional().describe("A project's ENS name to publish into. The seller must be one of its members"),
      ...prices,
      tags: z.array(z.string().max(32)).max(10).optional(),
      ...extras,
      replace: z.boolean().optional().describe("Only after the user agreed to replace a published listing that has nodes this draft lacks"),
    },
  },
  (input) => reply(() => seller.publish(input)),
);

server.registerTool(
  "price",
  {
    description: "Change a published listing's prices (and its GitHub repo or links) on ENS. Returns the local MetaMask link where the seller sends the change on Sepolia; show it to the user. Prices not given keep their current value. There's no payout setting: every sale pays the seller's own name.",
    inputSchema: { listing: label, ...prices, ...extras },
  },
  (input) => reply(() => seller.price(input)),
);

const member = z.string().describe("A seller's <label>.buymychat.eth name");

server.registerTool(
  "project_create",
  {
    description: "Create a project <label>.<your name>: an ENS name that groups listings from its members. The seller becomes its first member. Show the user the member list and get their yes first. Returns the MetaMask link that writes it. Refuses a name that's already a listing.",
    inputSchema: {
      label: z.string().describe("The project's label, like my-app"),
      description: z.string().max(200).optional().describe("One line about the project. Defaults to its label"),
      members: z.array(member).max(20).optional().describe("Other sellers who may publish into it"),
      ...extras,
    },
  },
  (input) => reply(() => seller.projectCreate(input)),
);

server.registerTool(
  "project_members",
  {
    description: "Add or remove members of a project. Show the user the new member list and get their yes first. Returns the MetaMask link where an owner of the project signs the change.",
    inputSchema: { project: z.string().describe("The project's ENS name"), add: z.array(member).max(20).optional(), remove: z.array(member).max(20).optional() },
  },
  (input) => reply(() => seller.projectMembers(input)),
);

server.registerTool(
  "withdraw",
  {
    description: "Take one of the seller's published listings off sale, or only one chat from its Chats. Nobody can buy or download it again, earlier buyers included; the sales history stays. Run it only after the user has said yes to withdrawing exactly this.",
    inputSchema: {
      listing: label,
      chat: z.string().optional().describe("Only this chat's id (its hash), to remove it from the listing's Chats"),
      clearRecords: z.boolean().optional().describe("Also return the MetaMask link that empties the listing's ENS records. Only when the user asks for it"),
    },
  },
  ({ listing, chat, clearRecords }) => reply(() => seller.withdraw(listing, chat, clearRecords)),
);

server.registerTool(
  "my_listings",
  { description: "The seller's published listings, each with its project, node count and the products it sells (ask, pack, chats) with their USD prices from ENS. Free." },
  () => reply(() => seller.myListings()),
);

server.registerTool(
  "sales",
  {
    description: "The seller's sales, newest first (up to 50), each with its product and a HashScan link to the payment. Free.",
    inputSchema: { listing: label.optional() },
  },
  ({ listing }) => reply(() => seller.sales(listing)),
);

// Chats (BMC-67): prepare a chat for sale, then approve and upload it once the user has said yes.
registerChatsTools(server, { ...deps, seller }, reply);

await server.connect(new StdioServerTransport());
