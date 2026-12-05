import { readDevice } from "@buymychat/wallet";
import {
  createBrowserModelCaller,
  discoverClaudeCodeChats,
  getNodeById,
  importChatToDb,
  loadKeepList,
  loadManualRedactions,
  openGraphDb,
  parseChatFileWithMeta,
  redactChat,
  scanForLeaks,
  updateNodeTitleAndBody,
  type callModel,
} from "@buymychat/vault";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { privateKeyToAccount } from "viem/accounts";
import { normalize } from "viem/ens";
import { DEVICE, type createBuyer, type Deps } from "./buyer.ts";

// The seller tools (BMC-65, Agent context §7.16): import chats into a listing, review its nodes, publish it, and
// manage it, from any MCP client. Like the CLI, this runs on the seller's machine: raw chats are read and redacted
// here, the draft graph stays in data/graph.sqlite in the project, and only approved nodes leave, signed by this device.

export type SellerDeps = Deps & {
  /** Runs a model task (redaction, extraction). Defaults to our API's model route, signed by this device. Tests pass their own. */
  modelCall?: typeof callModel;
};

/** How many of the project's chats import lists when none were picked, newest first. */
const MAX_LISTED_CHATS = 30;

/** A listing's label: one normalized ENS label, its permanent id, and the first part of <label>.<seller>. */
export function listingLabel(label: string): string {
  const given = label.trim();
  let clean = "";
  try {
    clean = normalize(given);
  } catch {
    // not a valid ENS label: refused below
  }
  if (!clean || clean !== given || clean.includes(".")) {
    throw new Error(`"${label}" isn't a listing label. Use lowercase letters, digits and hyphens, with no dots, like x402-hedera-payments. It becomes <label>.<your name> and can't change later.`);
  }
  return clean;
}

/** The repo's package name, or its folder name: the project's own name is public, so redaction keeps it (as the CLI does). */
function projectName(root: string): string {
  try {
    const name: unknown = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).name;
    if (typeof name === "string" && name) return name;
  } catch {
    // no package.json: the folder name
  }
  return path.basename(root);
}

export function createSeller(deps: SellerDeps, buyer: ReturnType<typeof createBuyer>) {
  const repo = deps.dir ?? process.cwd();
  const device = deps.device ?? (() => readDevice({ device: DEVICE }));

  /** The connected seller: their name, and this device's key, which signs model calls and publishes. */
  function seller() {
    const file = device();
    if (!file?.approval || !file.name) throw new Error("This MCP isn't connected yet. Call connect first: selling needs your <label>.buymychat.eth name.");
    if (file.approval.expiresAt * 1000 <= Date.now()) throw new Error("This device's approval has expired. Call connect with your name to approve it again.");
    return { name: file.name, account: privateKeyToAccount(file.privateKey) };
  }

  /** The draft graph, the same file the CLI uses, so a draft started in either one continues in the other. */
  async function withDb<T>(run: (db: DatabaseSync) => T | Promise<T>): Promise<T> {
    const db = openGraphDb(undefined, repo);
    try {
      return await run(db);
    } finally {
      db.close();
    }
  }

  /**
   * Imports the picked chats into a listing: parse, redact on this machine, extract nodes, and save them as proposed.
   * Without chats it lists the project's chats and imports nothing, because every import costs model calls.
   */
  async function importChats(label: string, title?: string, chats?: string[], folder?: string) {
    const id = listingLabel(label);
    // Only this project's chats (the repo, its worktrees and subfolders), unless the user names another folder.
    const root = folder ? path.resolve(repo, folder) : repo;
    const found = discoverClaudeCodeChats({ repoRoot: root }).chats;
    if (!chats?.length) {
      const listed = found
        .map((chat) => ({ chat, stat: fs.statSync(chat.transcriptPath) }))
        .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs)
        .slice(0, MAX_LISTED_CHATS)
        .map(({ chat, stat }) => ({ id: chat.sessionId, lastActive: stat.mtime.toISOString(), sizeKb: Math.round(stat.size / 1024) }));
      return {
        chats: listed,
        ...(found.length > listed.length ? { more: found.length - listed.length } : {}),
        next: "Nothing was imported. Ask the user which of these chats belong in the listing, then call import again with their ids in chats. Each chat costs model calls.",
      };
    }
    const picked = chats.map((want) => found.find((chat) => chat.sessionId === want || chat.chatHash === want) ?? want);
    const unknown = picked.filter((chat) => typeof chat === "string");
    if (unknown.length > 0) throw new Error(`Not chats of this project: ${unknown.join(", ")}. Call import without chats to list them.`);

    const { name, account } = seller();
    const modelCall = deps.modelCall ?? createBrowserModelCaller({ apiUrl: await buyer.api(), owner: name, account, fetchFn: deps.fetchFn });
    const settings = {
      manualRedactions: loadManualRedactions(path.join(root, "data", "redactions.json")),
      projectName: projectName(root),
      keepTerms: loadKeepList(path.join(root, "data", "keep.json")),
    };
    return withDb(async (db) => {
      const existing = getNodeById(db, id);
      // Checked before any model call, so a new listing without a title costs nothing.
      if (!existing && !title?.trim()) throw new Error(`${id} is a new listing, so it needs a title too. Ask the user for one.`);
      const results: Array<Record<string, unknown>> = [];
      for (const chat of picked as Exclude<(typeof picked)[number], string>[]) {
        const parsed = parseChatFileWithMeta(chat.transcriptPath, { sessionId: chat.sessionId, projectId: chat.projectId, repoRoot: root, synthetic: false, source: "claude-code" });
        const redacted = await redactChat(parsed, { repoRoot: root, ...settings, modelCall, fetchFn: deps.fetchFn });
        const leaks = scanForLeaks(redacted.turns);
        if (leaks.length > 0) {
          // Only what was found and where, never the text itself.
          results.push({ chat: chat.chatHash, refused: `The leak scanner still finds ${leaks.length} possible secret(s) after redaction: ${leaks.slice(0, 5).join("; ")}. Add rules to data/redactions.json and import it again.` });
          continue;
        }
        const imported = await importChatToDb(db, redacted, { featureId: id, ...(title?.trim() ? { featureTitle: title.trim() } : {}), modelCall, fetchFn: deps.fetchFn });
        results.push({ chat: chat.chatHash, nodes: imported.nodes.length, ...(redacted.reviewError ? { warning: `Part of it fell back to rules-only redaction: ${redacted.reviewError}` } : {}) });
      }
      // The title can change at any time; the label can't.
      const node = getNodeById(db, id);
      if (node && title?.trim() && node.title !== title.trim()) updateNodeTitleAndBody(db, id, title, node.body);
      return {
        listing: id,
        title: getNodeById(db, id)?.title ?? title,
        imported: results,
        next: "Call review_list with this listing, and go through the proposed nodes with the user.",
      };
    });
  }

  return { importChats };
}
