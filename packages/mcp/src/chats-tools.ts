import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  approveChats,
  CHATS_LICENCE,
  ChatsRefused,
  createBrowserModelCaller,
  DEFAULT_APPROVALS_FILE,
  DEFAULT_CHATS_DIR,
  discoverChats,
  exportChats,
  loadKeepList,
  loadManualRedactions,
  parseChatFileWithMeta,
  publishChat,
  sha256Text,
  WHOLE_CHAT_WARNING,
  writeChatsExport,
  type callModel,
} from "@buymychat/vault";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { listingLabel, projectName, type createSeller } from "./seller.ts";

// Chats from the MCP (BMC-67, Agent context 7.14): prepare one of this project's chats to be sold whole, with the same
// pipeline as the CLI and the web (third-party tool output dropped, long output capped, every turn reviewed by the
// model, a clean leak scan), then approve that exact file by its sha256 and upload it to a published listing.
// Nothing leaves this machine before the user approves, and the approval goes in the same file the CLI uses.

export type ChatsDeps = { seller: ReturnType<typeof createSeller>; fetchFn?: typeof fetch; modelCall?: typeof callModel };

const CHAT_ID = /^[0-9a-f]{16}$/;

export function createChatsTools(deps: ChatsDeps) {
  const files = (repo: string) => ({ dir: path.join(repo, DEFAULT_CHATS_DIR), approvalsPath: path.join(repo, DEFAULT_APPROVALS_FILE) });

  /** Runs the Chats pipeline on one of this project's chats and writes the file and its review copy. Uploads nothing. */
  async function prepare(chat: string) {
    const { name, account, apiUrl, repo } = await deps.seller.credentials();
    // The same discovery as import (every source adapter, BMC-78), so any chat import lists can be prepared (BMC-86).
    const found = (await discoverChats({ repoRoot: repo })).chats.find((c) => c.chatHash === chat || c.sessionId === chat);
    if (!found) throw new Error(`${chat} isn't one of this project's chats. Call import without chats to list them.`);
    const parsed = parseChatFileWithMeta(found.transcriptPath, { sessionId: found.sessionId, projectId: found.projectId, repoRoot: repo, synthetic: false, source: found.source });
    let exported;
    try {
      exported = await exportChats(parsed, {
        repoRoot: repo,
        projectName: projectName(repo),
        manualRedactions: loadManualRedactions(path.join(repo, "data", "redactions.json")),
        keepTerms: loadKeepList(path.join(repo, "data", "keep.json")),
        modelCall: deps.modelCall ?? createBrowserModelCaller({ apiUrl, seller: name, account, fetchFn: deps.fetchFn }),
      });
    } catch (error) {
      if (error instanceof ChatsRefused) return { chat: found.chatHash, refused: error.message, next: "Nothing was written or uploaded. Fix what it says, then call chats_prepare again." };
      throw error;
    }
    const written = writeChatsExport(exported, files(repo).dir);
    return {
      chat: written.chatHash,
      sha256: written.sha256,
      file: path.relative(repo, written.jsonlPath),
      review: path.relative(repo, written.markdownPath),
      stats: exported.records.find((record) => !record.sidechain)?.stats,
      subagentChains: exported.records.filter((record) => record.sidechain).length,
      warning: WHOLE_CHAT_WARNING,
      licence: `${CHATS_LICENCE}: docs/licence/${CHATS_LICENCE}.md. Buyers may train on it but not resell it.`,
      next: "Show the user the review file, this summary, the warning and the licence. Only if they say yes, and name everyone in the chat who agreed, call chats_approve with this sha256.",
    };
  }

  /** Approves the prepared file only if it's still the one the user was shown, then uploads it to the listing's Chats. */
  async function approve(input: { listing: string; chat: string; sha256: string; consent: string[] }) {
    // The id names a file on disk, so only a chat id from chats_prepare gets that far.
    if (!CHAT_ID.test(input.chat)) throw new Error(`"${input.chat}" isn't a chat id from chats_prepare.`);
    const { name, account, apiUrl, repo } = await deps.seller.credentials();
    const where = files(repo);
    const jsonlPath = path.join(where.dir, `${input.chat}.jsonl`);
    if (!fs.existsSync(jsonlPath)) throw new Error(`Nothing is prepared for ${input.chat}. Call chats_prepare first.`);
    const jsonl = fs.readFileSync(jsonlPath, "utf8");
    if (sha256Text(jsonl) !== input.sha256) {
      throw new Error("That isn't the file the user was shown: its sha256 changed since chats_prepare. Prepare it again and show them the new summary.");
    }
    const approval = approveChats(input.chat, input.consent, where);
    const listing = `${listingLabel(input.listing)}.${name}`;
    const uploaded = await publishChat(apiUrl, { seller: name, listing, chatHash: input.chat, sha256: approval.sha256, jsonl }, account, deps.fetchFn);
    return { ...uploaded, consent: approval.consent, next: `It's on sale with ${listing} once the listing has a chats price: set chatsPrice with the price tool.` };
  }

  return { prepare, approve };
}

/** The two Chats tools, registered on the MCP server with its own reply wrapper. */
export function registerChatsTools(server: McpServer, deps: ChatsDeps, reply: (run: () => Promise<unknown>) => Promise<{ content: Array<{ type: "text"; text: string }> }>) {
  const chats = createChatsTools(deps);
  server.registerTool(
    "chats_prepare",
    {
      description:
        "Sell step for Chats: prepare one of this project's chats to be sold whole, as training data, with a listing. On this machine it drops third-party tool output, caps long output, has the model review every turn and runs the leak scanner, then writes the file and a review copy under data/chats/. Returns their paths, a summary and the file's sha256. Uploads nothing, but needs this MCP connected (connect), because the model review is signed by this device. Costs model calls. Show the user the review file, the summary, the whole-chat warning and the licence before chats_approve.",
      inputSchema: { chat: z.string().describe("The chat's id, from import's list of this project's chats") },
    },
    ({ chat }) => reply(() => chats.prepare(chat)),
  );
  server.registerTool(
    "chats_approve",
    {
      description:
        "Approve one prepared chat for sale and upload it to a published listing's Chats. Call this only after the user has read the chats_prepare summary, the review file and the whole-chat warning (the whole chat is sold, including any parts about other work), and said yes. Never approve on your own. Pass the names of everyone in the chat who agreed. It refuses unless sha256 is exactly the prepared file's. The listing must be published, and some of its nodes must come from this chat.",
      inputSchema: {
        listing: z.string().describe("The published listing's label, like x402-hedera-payments"),
        chat: z.string().describe("The chat id chats_prepare returned"),
        sha256: z.string().regex(/^[0-9a-f]{64}$/).describe("The sha256 chats_prepare returned, which the user saw"),
        consent: z.array(z.string().min(1)).min(1).describe("Everyone in the chat who agreed to the sale, by name"),
      },
    },
    (input) => reply(() => chats.approve(input)),
  );
}
