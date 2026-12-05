import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { DEFAULT_GRAPH_DB_REL, getNodeById, openGraphDb } from "./db.ts";
import {
  discoverClaudeCodeChats,
  discoverAntigravityChats,
  type DiscoveredChat,
} from "./discover.ts";
import { sellerCredentials, postToApi } from "./api.ts";
import { importChat } from "./extract-node.ts";
import { parseChatFileWithMeta } from "./parse.ts";
import { buildPublishBody, defaultProjectName } from "./publish.ts";
import { approveAll, listListingReviews, moveNodes, proposedNodes, rejectNodes, ReviewRefused, setReviewStatus, type ReviewItem } from "./review.ts";
import { signPublish, signPublishChat } from "./sign.ts";
import {
  redactChat,
  scanForLeaks,
  type RedactedChatMeta,
} from "./redact.ts";
import { loadKeepList, loadManualRedactions } from "./redact-node.ts";
import {
  approveChats,
  checkChatsApproval,
  DEFAULT_APPROVALS_FILE,
  DEFAULT_CHATS_DIR,
  exportChats,
  ChatsRefused,
  WHOLE_CHAT_WARNING,
  writeChatsExport,
} from "./chats.ts";
import type { DatabaseSync } from "node:sqlite";
import type {
  GraphNode,
  ManualRedactionRule,
  NodeType,
  RedactionKind,
  RedactionSpan,
  ChatMetadata,
  Turn,
} from "./types.ts";

type CliCommand = "ingest" | "ingest-parse" | "chats-export" | "chats-approve" | "publish" | "review";

export type CliRuntimeOptions = {
  fetchFn?: typeof fetch;
};

type CliOptions = {
  command: CliCommand;
  source: ChatMetadata["source"];
  repoRoot: string;
  dbPath: string;
  projectId?: string;
  featureId?: string;
  featureTitle?: string;
  conversationIds: string[];
  files: string[];
  outPath?: string;
  limit?: number;
  apiUrl?: string;
  chatHash?: string;
  consent: string[];
  listing?: string;
  project?: string;
  approveAll: boolean;
  reject: string[];
  move: string[];
  moveTo?: string;
};

type ProcessedChatReport = {
  meta: RedactedChatMeta;
  turnCount: number;
  spanCounts: Partial<Record<RedactionKind, number>>;
  /** Turns the model did not review; they keep the rules-only redaction. */
  unreviewedTurnCount: number;
  reviewError?: string;
  leakFindings: string[];
  turns: Turn[];
  spans: RedactionSpan[];
};

type RedactionSettings = {
  manualRedactions: ManualRedactionRule[];
  projectName: string;
  keepTerms: string[];
};

function parseCliArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    command: "ingest",
    source: "claude-code",
    repoRoot: process.cwd(),
    dbPath: DEFAULT_GRAPH_DB_REL,
    conversationIds: [],
    files: [],
    consent: [],
    approveAll: false,
    reject: [],
    move: [],
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "ingest" || arg === "ingest-parse") {
      opts.command = arg;
    } else if (arg === "chats") {
      const sub = argv[++i];
      if (sub !== "export" && sub !== "approve") {
        throw new Error("Usage: vault chats <export|approve>. Run vault --help.");
      }
      opts.command = sub === "export" ? "chats-export" : "chats-approve";
    } else if (arg === "publish" || arg === "review") {
      opts.command = arg;
    } else if (arg === "--listing" && argv[i + 1]) {
      opts.listing = argv[++i]!.toLowerCase();
    } else if (arg === "--project" && argv[i + 1]) {
      opts.project = argv[++i]!.toLowerCase();
    } else if (arg === "--approve-all") {
      opts.approveAll = true;
    } else if (arg === "--reject" && argv[i + 1]) {
      opts.reject.push(argv[++i]!);
    } else if (arg === "--move" && argv[i + 1]) {
      opts.move.push(argv[++i]!);
    } else if (arg === "--to" && argv[i + 1]) {
      opts.moveTo = argv[++i]!;
    } else if (arg === "--consent" && argv[i + 1]) {
      opts.consent.push(...argv[++i]!.split(","));
    } else if (arg === "--source" && argv[i + 1]) {
      const source = argv[++i];
      if (source !== "claude-code" && source !== "local-agent") {
        throw new Error(`Unknown --source ${source}; use claude-code or local-agent`);
      }
      opts.source = source;
    } else if (arg === "--repo" && argv[i + 1]) {
      opts.repoRoot = path.resolve(argv[++i]!);
    } else if (arg === "--db" && argv[i + 1]) {
      opts.dbPath = argv[++i]!;
    } else if (arg === "--project-id" && argv[i + 1]) {
      opts.projectId = argv[++i]!;
    } else if (arg === "--feature-id" && argv[i + 1]) {
      opts.featureId = argv[++i]!;
    } else if (arg === "--feature-title" && argv[i + 1]) {
      opts.featureTitle = argv[++i]!;
    } else if (arg === "--conversation" && argv[i + 1]) {
      opts.conversationIds.push(argv[++i]!);
    } else if (arg === "--file" && argv[i + 1]) {
      opts.files.push(argv[++i]!);
    } else if (arg === "--out" && argv[i + 1]) {
      opts.outPath = argv[++i]!;
    } else if (arg === "--limit" && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i]!, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        opts.limit = parsed;
      }
    } else if (arg === "--api-url" && argv[i + 1]) {
      opts.apiUrl = argv[++i]!;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        [
          "Usage: vault <ingest|ingest-parse> [--source claude-code|local-agent] [--repo <dir>] [--db <data/graph.sqlite>] [--project-id <id>] [--feature-id <id> [--feature-title <title>]] [--conversation <id>] [--file <path>] [--limit <n>] [--out <data/out.json>]",
          "       vault chats export [--conversation <id>] [--file <path>] [--limit <n>]",
          '       vault chats approve <chatHash> --consent "Name One,Name Two"    sells the whole chat, so name everyone in it',
          "       vault review [--db <data/graph.sqlite>]               list features with their proposed, approved and rejected node counts",
          "       vault review <featureId>                              approve or reject the feature's proposed nodes one at a time",
          "       vault review <featureId> [--reject <nodeId>]... [--approve-all]   no prompts: reject those nodes, then approve the rest",
          "       vault review --move <nodeId>... --to <label>          move nodes to another listing (a chat is imported once)",
          "       vault publish <label> [--project <project.your-ens.eth>] [--db <data/graph.sqlite>]   publishes <label>.<your-ens.eth>",
          "       vault login --name <your-ens.eth> [--fund <hbar>]   approve this computer as a device in MetaMask",
          "       vault device                                        show this device, its approval and its pocket",
          "       vault refill <hbar>                                 top up this device's pocket from the owner's refill budget",
          "       vault logout                                        return the pocket's HBAR to the owner and remove this device",
        ].join("\n"),
      );
      process.exit(0);
    } else if (!arg!.startsWith("-") && (opts.command === "publish" || opts.command === "review") && !opts.featureId) {
      opts.featureId = arg;
    } else if (!arg!.startsWith("-") && opts.command === "chats-approve" && !opts.chatHash) {
      opts.chatHash = arg;
    } else {
      // Never fall back to the default command: a mistyped publish must not start a paid import.
      throw new Error(`Unknown argument "${arg}". Run vault --help.`);
    }
  }
  return opts;
}

// The repo's package name, or its folder name: the project's own name is public and never redacted.
function readProjectName(repoRoot: string): string {
  try {
    const name: unknown = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8")).name;
    if (typeof name === "string" && name) {
      return name;
    }
  } catch {
    // No package.json: fall back to the folder name.
  }
  return path.basename(repoRoot);
}

function summarizeSpanKinds(spans: RedactionSpan[]): Partial<Record<RedactionKind, number>> {
  const counts: Partial<Record<RedactionKind, number>> = {};
  for (const span of spans) {
    counts[span.kind] = (counts[span.kind] ?? 0) + 1;
  }
  return counts;
}

function summarizeNodeTypes(nodes: GraphNode[]): Partial<Record<NodeType, number>> {
  const counts: Partial<Record<NodeType, number>> = {};
  for (const node of nodes) {
    counts[node.type] = (counts[node.type] ?? 0) + 1;
  }
  return counts;
}

function loadRepoEnv(repoRoot: string): void {
  const envFile = path.join(repoRoot, ".env");
  if (!fs.existsSync(envFile)) return;
  const parsedEnv = parseEnv(fs.readFileSync(envFile, "utf8"));
  for (const [key, value] of Object.entries(parsedEnv)) {
    if (typeof value === "string" && value.length > 0 && !process.env[key]) {
      process.env[key] = value;
    }
  }
}

function parseDiscoveredChat(chat: DiscoveredChat, opts: CliOptions) {
  return parseChatFileWithMeta(chat.transcriptPath, {
    sessionId: chat.sessionId,
    projectId: chat.projectId,
    ...(chat.title ? { title: chat.title } : {}),
    ...(chat.summary ? { summary: chat.summary } : {}),
    ...(chat.createTime ? { createTime: chat.createTime } : {}),
    ...(chat.updateTime ? { updateTime: chat.updateTime } : {}),
    ...(chat.parentConversationId
      ? { parentConversationId: chat.parentConversationId }
      : {}),
    ...(chat.rootConversationId ? { rootConversationId: chat.rootConversationId } : {}),
    repoRoot: opts.repoRoot,
    synthetic: false,
    source: opts.source,
  });
}

async function prepareRedactedChat(
  chat: DiscoveredChat,
  opts: CliOptions,
  settings: RedactionSettings,
  fetchFn?: typeof fetch,
): Promise<{
  redacted: Awaited<ReturnType<typeof redactChat>>;
  leakFindings: string[];
}> {
  const redacted = await redactChat(parseDiscoveredChat(chat, opts), {
    repoRoot: opts.repoRoot,
    ...settings,
    ...(opts.apiUrl ? { apiUrl: opts.apiUrl } : {}),
    ...(fetchFn ? { fetchFn } : {}),
  });
  if (redacted.reviewError) {
    console.error(
      `Warning: ${redacted.unreviewedTurnIds.length} turns of chat ${redacted.meta.chatHash} fell back to rules-only redaction: ${redacted.reviewError}`,
    );
  }

  return { redacted, leakFindings: scanForLeaks(redacted.turns) };
}

// Escape codes from tool output would garble the terminal, or hide text from the reviewer, so they print as text.
// C1 controls and bidi overrides too: they can run as terminal commands or reorder what the reviewer reads.
const visible = (text: string) =>
  text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

function renderReviewItem({ node, quotes, leaks }: ReviewItem, index: number, total: number): string {
  const lines = [``, `[${index + 1}/${total}] ${node.type}  ${node.id}${node.synthetic ? "  (synthetic)" : ""}`, `Title: ${visible(node.title)}`];
  if (node.body) lines.push("", visible(node.body));
  // The quotes are published with the node, so the reviewer sees each one exactly as it will go out.
  for (const quote of quotes) {
    lines.push("", `Quote from chat ${quote.chatHash}${quote.marks.length ? ` (redacted: ${quote.marks.join(", ")})` : ""}:`, `  > ${visible(quote.quote ?? "(no quote)")}`);
  }
  if (leaks.length > 0) {
    lines.push("", `The leak scanner still finds: ${leaks.join("; ")}. This node can only be rejected or skipped.`);
  }
  return lines.join("\n");
}

async function reviewInteractively(db: DatabaseSync, featureId: string): Promise<void> {
  const items = proposedNodes(db, featureId);
  if (items.length > 0 && !process.stdin.isTTY) {
    throw new Error(`vault review ${featureId} needs a terminal to prompt. In scripts, use --approve-all or --reject <nodeId>.`);
  }
  const tally = { approved: 0, rejected: 0, skipped: 0 };
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    walk: for (const [index, item] of items.entries()) {
      console.log(renderReviewItem(item, index, items.length));
      for (;;) {
        // Ctrl+D or a closed stdin counts as quit, so the summary still prints.
        const key = (await rl.question("[a]pprove, [r]eject, [s]kip, [q]uit? ").catch(() => "q")).trim().toLowerCase();
        if (key === "a" || key === "r") {
          const status = key === "a" ? "approved" : "rejected";
          try {
            setReviewStatus(db, featureId, item.node.id, status);
          } catch (error) {
            if (!(error instanceof ReviewRefused)) throw error;
            console.log(error.message);
            continue;
          }
          tally[status]++;
          break;
        }
        if (key === "s") {
          tally.skipped++;
          break;
        }
        if (key === "q") break walk;
      }
    }
  } finally {
    rl.close();
  }
  console.log(`\nApproved ${tally.approved}, rejected ${tally.rejected}, skipped ${tally.skipped}; ${proposedNodes(db, featureId).length} still proposed.`);
  console.log(`Next: vault publish ${featureId}`);
}

// Handled by device-cli.ts, which is loaded only for these, so the rest of the vault never loads the Hedera SDK.
const DEVICE_COMMANDS = new Set(["login", "device", "refill", "logout"]);

export async function runCli(argv: string[], runtime: CliRuntimeOptions = {}): Promise<number> {
  if (DEVICE_COMMANDS.has(argv[0] ?? "")) {
    loadRepoEnv(process.cwd());
    const { runDeviceCli } = await import("./device-cli.ts");
    return runDeviceCli(argv, runtime);
  }
  const opts = parseCliArgs(argv);
  if (opts.featureTitle && !opts.featureId) {
    throw new Error('--feature-title names a new feature, so it needs an ID too: --feature-id <id> --feature-title "<title>"');
  }
  loadRepoEnv(opts.repoRoot);
  const chatsFiles = {
    dir: path.join(opts.repoRoot, DEFAULT_CHATS_DIR),
    approvalsPath: path.join(opts.repoRoot, DEFAULT_APPROVALS_FILE),
  };

  if (opts.command === "review") {
    if (!opts.featureId && (opts.approveAll || opts.reject.length > 0)) {
      throw new Error("Name the feature: vault review <featureId> --approve-all");
    }
    const db = openGraphDb(opts.dbPath, opts.repoRoot);
    try {
      if (opts.move.length > 0 || opts.moveTo) {
        if (opts.move.length === 0 || !opts.moveTo) throw new Error("Usage: vault review --move <nodeId>... --to <label>");
        moveNodes(db, opts.move, opts.moveTo);
        console.log(JSON.stringify({ command: "review", moved: opts.move, to: opts.moveTo }, null, 2));
        return 0;
      }
      if (!opts.featureId) {
        console.log(JSON.stringify({ command: "review", listings: listListingReviews(db) }, null, 2));
        return 0;
      }
      if (opts.approveAll || opts.reject.length > 0) {
        const featureId = opts.featureId;
        // Rejections go first, so "--reject a --approve-all" approves everything except a.
        rejectNodes(db, featureId, opts.reject);
        const { approved, refused } = opts.approveAll ? approveAll(db, featureId) : { approved: [], refused: [] };
        console.log(
          JSON.stringify(
            { command: "review", label: featureId, rejected: opts.reject, approved, refused, next: `vault publish ${featureId}` },
            null,
            2,
          ),
        );
        // Refused nodes stay proposed; a non-zero exit tells scripts that not everything was approved.
        return refused.length > 0 ? 1 : 0;
      }
      await reviewInteractively(db, opts.featureId);
    } finally {
      db.close();
    }
    return 0;
  }

  if (opts.command === "publish") {
    if (!opts.featureId) {
      throw new Error("Usage: vault publish <label> [--project <project.your-ens.eth>]");
    }
    const creds = sellerCredentials();
    // The listing's name is <label>.<seller> (BMC-79); --listing may still name it, but only that way.
    if (opts.listing && opts.listing !== `${opts.featureId}.${creds.seller}`) {
      throw new Error(`The listing is named after its label: ${opts.featureId}.${creds.seller}. Drop --listing.`);
    }
    const db = openGraphDb(opts.dbPath, opts.repoRoot);
    let body;
    try {
      body = buildPublishBody(db, opts.featureId, {
        seller: creds.seller,
        project: opts.project ?? defaultProjectName(readProjectName(opts.repoRoot), creds.seller),
      });
    } finally {
      db.close();
    }
    const signed = await signPublish(body, creds.account);
    const reply = await postToApi<Record<string, unknown>>(creds.apiUrl, "/api/publish", signed, runtime.fetchFn);
    // Then the listing's Chats: every approved chat its nodes quote, one signed request each (Agent context 7.14).
    // Chats is opt-in, so an unapproved chat is skipped; a changed or failed one is reported and the nodes stay.
    const chats: Array<Record<string, unknown>> = [];
    for (const chatHash of new Set(body.provenance.map((row) => row.chatHash))) {
      const check = checkChatsApproval(chatHash, chatsFiles);
      if (!check.approved) {
        chats.push({ chatHash, uploaded: false, reason: check.reason });
        continue;
      }
      const jsonl = fs.readFileSync(path.join(chatsFiles.dir, `${chatHash}.jsonl`), "utf8");
      const upload = await signPublishChat({ seller: creds.seller, listing: body.listing, chatHash, sha256: check.approval.sha256, jsonl }, creds.account);
      try {
        chats.push({ chatHash, uploaded: true, ...(await postToApi<Record<string, unknown>>(creds.apiUrl, "/api/publish/chat", upload, runtime.fetchFn)) });
      } catch (error) {
        chats.push({ chatHash, uploaded: false, reason: error instanceof Error ? error.message : "upload failed" });
      }
    }
    console.log(JSON.stringify({ command: "publish", ...reply, chats }, null, 2));
    return chats.some((chat) => !chat.uploaded && chat.reason !== "not approved") ? 1 : 0;
  }

  if (opts.command === "chats-approve") {
    if (!opts.chatHash) {
      throw new Error('Name the chat: vault chats approve <chatHash> --consent "Name One,Name Two"');
    }
    const approval = approveChats(opts.chatHash, opts.consent, chatsFiles);
    console.error(WHOLE_CHAT_WARNING);
    console.log(JSON.stringify({ command: "chats approve", ...approval, warning: WHOLE_CHAT_WARNING }, null, 2));
    return 0;
  }

  const explicit = {
    ...(opts.conversationIds.length > 0 ? { conversationIds: opts.conversationIds } : {}),
    ...(opts.files.length > 0 ? { files: opts.files } : {}),
  };
  const discovery =
    opts.source === "claude-code"
      ? discoverClaudeCodeChats({ repoRoot: opts.repoRoot, ...explicit })
      : await discoverAntigravityChats({
          repoRoot: opts.repoRoot,
          ...(opts.projectId ? { projectId: opts.projectId } : {}),
          ...explicit,
        });

  const targetChats = opts.limit
    ? discovery.chats.slice(0, opts.limit)
    : discovery.chats;
  const settings: RedactionSettings = {
    manualRedactions: loadManualRedactions(path.join(opts.repoRoot, "data", "redactions.json")),
    projectName: readProjectName(opts.repoRoot),
    keepTerms: loadKeepList(path.join(opts.repoRoot, "data", "keep.json")),
  };

  if (opts.command === "chats-export") {
    const exported: Array<Record<string, unknown>> = [];
    let refused = 0;
    for (const chat of targetChats) {
      try {
        const result = await exportChats(parseDiscoveredChat(chat, opts), {
          repoRoot: opts.repoRoot,
          ...settings,
          ...(opts.apiUrl ? { apiUrl: opts.apiUrl } : {}),
          ...(runtime.fetchFn ? { fetchFn: runtime.fetchFn } : {}),
        });
        const written = writeChatsExport(result, chatsFiles.dir);
        exported.push({
          chatHash: written.chatHash,
          records: result.records.length,
          stats: result.records.find((record) => !record.sidechain)?.stats,
          review: path.relative(opts.repoRoot, written.markdownPath),
          jsonl: path.relative(opts.repoRoot, written.jsonlPath),
          sha256: written.sha256,
          next: `vault chats approve ${written.chatHash} --consent "Name One,Name Two"`,
        });
      } catch (error) {
        if (!(error instanceof ChatsRefused)) throw error;
        refused++;
        console.error(`Refused chat ${chat.sessionId.slice(0, 8)}…: ${error.message}`);
      }
    }
    console.log(JSON.stringify({ command: "chats export", exported, refused }, null, 2));
    return refused > 0 ? 1 : 0;
  }

  if (opts.command === "ingest") {
    const db = openGraphDb(opts.dbPath, opts.repoRoot);
    try {
      // Checked before the loop: redaction already calls the model, and a mistyped ID must cost nothing.
      if (opts.featureId && !opts.featureTitle?.trim() && !getNodeById(db, opts.featureId)) {
        throw new Error(`Listing not found: ${opts.featureId}. Give it a title to create it (--feature-title "<title>").`);
      }
      const chatSummaries: Array<Record<string, unknown>> = [];
      let totalNodes = 0;
      let totalEdges = 0;
      let totalProvenance = 0;
      let totalInputTokens = 0;
      let totalOutputTokens = 0;

      for (const chat of targetChats) {
        // Only messages no earlier import read are redacted and extracted, and each chunk is saved as it's done.
        const imported = await importChat(db, parseDiscoveredChat(chat, opts), {
          repoRoot: opts.repoRoot,
          ...settings,
          ...(opts.featureId ? { listing: opts.featureId } : {}),
          ...(opts.featureTitle ? { listingTitle: opts.featureTitle } : {}),
          ...(opts.apiUrl ? { apiUrl: opts.apiUrl } : {}),
          ...(runtime.fetchFn ? { fetchFn: runtime.fetchFn } : {}),
        });
        if (imported.reviewError) {
          console.error(
            `Warning: ${imported.unreviewedTurnIds.length} turns of chat ${imported.meta.chatHash} fell back to rules-only redaction: ${imported.reviewError}`,
          );
        }

        totalNodes += imported.nodes.length + (imported.chatNode ? 1 : 0);
        totalEdges += imported.edgesWritten;
        totalProvenance += imported.provenanceWritten;
        totalInputTokens += imported.usage.inputTokens;
        totalOutputTokens += imported.usage.outputTokens;

        chatSummaries.push({
          chatHash: imported.meta.chatHash,
          chatNodeId: imported.chatNode?.id ?? null,
          title: imported.meta.title ?? imported.meta.summary ?? null,
          synthetic: imported.meta.synthetic,
          newTurns: imported.newTurns,
          skippedTurns: imported.skippedTurns,
          redactions: summarizeSpanKinds(imported.spans),
          unreviewedTurnCount: imported.unreviewedTurnIds.length,
          nodesByType: summarizeNodeTypes(imported.nodes),
          edgesWritten: imported.edgesWritten,
          provenanceWritten: imported.provenanceWritten,
          usage: imported.usage,
        });
      }

      console.log(
        JSON.stringify(
          {
            command: "ingest",
            discoverySource: discovery.source,
            dbPath: path.isAbsolute(opts.dbPath)
              ? path.relative(opts.repoRoot, opts.dbPath) || path.basename(opts.dbPath)
              : opts.dbPath,
            chatCount: chatSummaries.length,
            skippedCount: discovery.skipped.length,
            totals: {
              nodes: totalNodes,
              edges: totalEdges,
              provenance: totalProvenance,
              inputTokens: totalInputTokens,
              outputTokens: totalOutputTokens,
              totalTokens: totalInputTokens + totalOutputTokens,
            },
            chats: chatSummaries,
            skipped: discovery.skipped,
          },
          null,
          2,
        ),
      );
      return 0;
    } finally {
      db.close();
    }
  }

  const reports: ProcessedChatReport[] = [];
  let totalLeaks = 0;

  for (const chat of targetChats) {
    const prepared = await prepareRedactedChat(chat, opts, settings, runtime.fetchFn);
    totalLeaks += prepared.leakFindings.length;

    reports.push({
      meta: prepared.redacted.meta,
      turnCount: prepared.redacted.turns.length,
      spanCounts: summarizeSpanKinds(prepared.redacted.spans),
      unreviewedTurnCount: prepared.redacted.unreviewedTurnIds.length,
      ...(prepared.redacted.reviewError ? { reviewError: prepared.redacted.reviewError } : {}),
      leakFindings: prepared.leakFindings,
      turns: prepared.redacted.turns,
      spans: prepared.redacted.spans,
    });
  }

  if (opts.outPath) {
    const resolvedOut = path.resolve(opts.repoRoot, opts.outPath);
    fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
    fs.writeFileSync(
      resolvedOut,
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          discoverySource: discovery.source,
          skipped: discovery.skipped,
          chats: reports,
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );
  }

  console.log(
    JSON.stringify(
      {
        command: "ingest-parse",
        discoverySource: discovery.source,
        chatCount: reports.length,
        skippedCount: discovery.skipped.length,
        chats: reports.map((r) => ({
          chatHash: r.meta.chatHash,
          title: r.meta.title ?? r.meta.summary ?? null,
          synthetic: r.meta.synthetic,
          turnCount: r.turnCount,
          redactions: r.spanCounts,
          unreviewedTurnCount: r.unreviewedTurnCount,
          leakCount: r.leakFindings.length,
        })),
        skipped: discovery.skipped,
      },
      null,
      2,
    ),
  );

  return totalLeaks > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : "Unknown error";
      console.error(`Vault CLI error: ${msg}`);
      process.exitCode = 1;
    });
}
