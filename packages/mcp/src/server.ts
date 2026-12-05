#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { createBuyer, sepoliaEns } from "./buyer.ts";

// The buyer MCP (BMC-23, Agent context §7.6): find, preview, ask and buy BuyMyChat listings from any MCP client.
// It is a device (§7.15): its own key in ~/.config/buymychat/mcp.json and its own pocket on Hedera testnet.
// stdout carries the MCP protocol, so nothing in this process may print to it: log to stderr only.

const server = new McpServer({ name: "buymychat", version: "0.1.0" });
const buyer = createBuyer({ ens: sepoliaEns(), fetchFn: fetch, env: process.env });

/** A tool's reply: JSON for data, plain text for messages, and the error's own words when it fails. */
async function reply(run: () => Promise<unknown>) {
  try {
    const result = await run();
    return { content: [{ type: "text" as const, text: typeof result === "string" ? result : JSON.stringify(result, null, 2) }] };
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

await server.connect(new StdioServerTransport());
