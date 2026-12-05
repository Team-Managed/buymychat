#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

// The buyer MCP (BMC-23, Agent context §7.6): find, preview, ask and buy BuyMyChat listings from any MCP client.
// It is a device (§7.15): its own key in ~/.config/buymychat/mcp.json and its own pocket on Hedera testnet.
// stdout carries the MCP protocol, so nothing in this process may print to it: log to stderr only.

const server = new McpServer({ name: "buymychat", version: "0.1.0" });

await server.connect(new StdioServerTransport());
