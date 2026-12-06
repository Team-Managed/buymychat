import { signCalls } from "@buymychat/wallet";
import {
  checkGithub,
  checkLabel,
  checkPrice,
  checkLinks,
  clearListingCalls,
  listingExistsVia,
  listingRecordCalls,
  listingTexts,
  locateName,
  membersCalls,
  priceCalls,
  projectRecordCalls,
  RECORD_KEYS,
  setTextsCall,
  type EnsCall,
  type EnsChain,
  type Link,
} from "@buymychat/wallet/ens-records";
import {
  buildPublishBody,
  createBrowserModelCaller,
  discoverChats,
  getNodeById,
  importChat,
  ImportRefused,
  loadKeepList,
  loadManualRedactions,
  listListingReviews,
  moveNodes,
  openGraphDb,
  parseChatFileWithMeta,
  parseChatTextWithMeta,
  postToApi,
  proposedNodes,
  readCodexFile,
  redact,
  rejectNodes,
  ReviewRefused,
  setReviewStatus,
  signPublish,
  signWithdraw,
  updateNodeTitleAndBody,
  withTransaction,
  type callModel,
  type ManualRedactionRule,
  type SourceId,
  type SourcedChat,
} from "@buymychat/vault";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { createPublicClient, http, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import type { createBuyer, Deps } from "./buyer.ts";

// The seller tools (BMC-65, Agent context §7.16): import chats into a listing, review its nodes, publish it, and
// manage it, from any MCP client. Like the CLI, this runs on the seller's machine: raw chats are read and redacted
// here, the draft graph stays in data/graph.sqlite in the project, and only approved nodes leave, signed by this device.

export type SellerDeps = Deps & {
  /** Runs a model task (redaction, extraction). Defaults to our API's model route, signed by this device. Tests pass their own. */
  modelCall?: typeof callModel;
  /** Reads ENS's registry and resolvers on Sepolia, for the record builders. Tests pass their own. */
  ensClient?: EnsChain;
  /** Serves the local MetaMask page that sends ENS transactions (BMC-60). Tests stand in for it. */
  sign?: typeof signCalls;
};

/** How many of the project's chats import lists when none were picked, newest first. */
const MAX_LISTED_CHATS = 30;
/** How many proposed nodes review_list shows at once. Reviewed ones drop out, so the next call shows the next ones. */
const MAX_REVIEW_NODES = 20;

export type Prices = { askPrice?: string; packPrice?: string; chatsPrice?: string };

/** Checked before the connection, so an agent that isn't connected yet still learns its price is wrong. */
function checkPrices({ askPrice, packPrice, chatsPrice }: Prices): void {
  checkPrice(askPrice, "Ask");
  checkPrice(packPrice, "Pack");
  checkPrice(chatsPrice, "Chats");
}
/** Optional links on a listing or a project, written as com.github and eth.buymychat.links (Agent context §7.8). */
export type Extras = { github?: string; links?: Link[] };

/**
 * A listing's (or project's) label: its permanent id and the first part of <label>.<seller>. Checked with BMC-60's
 * rule at import, so a label that publish would refuse is never started, and never silently lowercased.
 */
export function listingLabel(label: string, what = "listing"): string {
  const given = label.trim();
  try {
    if (checkLabel(given) === given) return given;
  } catch {
    // refused below, in this tool's words
  }
  throw new Error(`"${label}" isn't a ${what} label. Use lowercase letters, digits and inner hyphens, up to 63, with no dots, like x402-hedera-payments. It becomes <label>.<your name> and can't change later.`);
}

/** The repo's package name, or its folder name: the project's own name is public, so redaction keeps it (as the CLI does). */
export function projectName(root: string): string {
  try {
    const name: unknown = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).name;
    if (typeof name === "string" && name) return name;
  } catch {
    // no package.json: the folder name
  }
  return path.basename(root);
}

/** How much of a chat is parsed for its first message, and how long a listed title may be. */
const TITLE_HEAD_CHARS = 256 * 1024;
const TITLE_MAX_CHARS = 80;

/** Claude Code writes its own short title as ai-title records; the latest one wins, as in the parser. */
function latestAiTitle(raw: string): string | undefined {
  const at = raw.lastIndexOf('"aiTitle"');
  if (at < 0) return undefined;
  const end = raw.indexOf("\n", at);
  try {
    const record = JSON.parse(raw.slice(raw.lastIndexOf("\n", at) + 1, end < 0 ? undefined : end)) as { type?: unknown; aiTitle?: unknown };
    return record.type === "ai-title" && typeof record.aiTitle === "string" ? record.aiTitle : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A short title for import's chat list, so the agent can tell chats apart: the agent's own title (Antigravity's, or
 * Claude Code's ai-title), else the first thing the user typed. Made on this machine with rules-only redaction, no
 * model call, and shown only to the local agent. Undefined when the chat can't be read.
 */
export function chatTitle(chat: SourcedChat, options: { repoRoot: string; manualRedactions?: ManualRedactionRule[] }): string | undefined {
  try {
    let text = chat.title?.trim();
    if (!text) {
      const raw = chat.source === "codex" ? readCodexFile(chat.transcriptPath) : fs.readFileSync(chat.transcriptPath, "utf8");
      // The head is enough for the first message; a line cut in half is skipped by the parser.
      const head = parseChatTextWithMeta(raw.slice(0, TITLE_HEAD_CHARS), { sessionId: chat.sessionId, source: chat.source });
      // Skips tool results, side chains and command or system wrappers (<command-name>, <system-reminder>…).
      text = latestAiTitle(raw) ?? head.turns.find((turn) => turn.role === "user" && !turn.isSidechain && /^\s*[^\s<]/.test(turn.text))?.text;
    }
    if (!text?.trim()) return undefined;
    const line = redact([{ id: "title", parentId: null, chatHash: chat.chatHash, role: "user", text, timestamp: "" }], options).turns[0]!.text.replace(/\s+/g, " ").trim();
    return line.length > TITLE_MAX_CHARS ? `${line.slice(0, TITLE_MAX_CHARS - 1).trimEnd()}…` : line;
  } catch {
    return undefined;
  }
}

export function createSeller(deps: SellerDeps, buyer: ReturnType<typeof createBuyer>) {
  const repo = deps.dir ?? process.cwd();
  const ensClient = deps.ensClient ?? createPublicClient({ chain: sepolia, transport: http(deps.env.SEPOLIA_RPC_URL || undefined) });
  const sign = deps.sign ?? signCalls;
  const log = deps.log ?? ((line: string) => console.error(line));

  /**
   * The connected seller: their name, and this device's key, which signs model calls and publishes. A device connected
   * without a name (BMC-90) first asks the API for its wallet's own name, so a name claimed in any client is picked up.
   */
  async function seller() {
    const file = await buyer.refreshName();
    if (!file?.approval) throw new Error("This MCP isn't connected yet. Call connect first. Selling needs your <label>.buymychat.eth name: pass claimLabel to claim one for free, or name if you have one.");
    if (!file.name) throw new Error("Selling needs your own <label>.buymychat.eth name, and this device has none yet. Ask the user: if they already have one, call connect with name; otherwise ask for a label and call connect with claimLabel to claim one for free (one signature). Buying works without it.");
    if (file.approval.expiresAt * 1000 <= Date.now()) throw new Error("This device's approval has expired. Call connect with your name to approve it again.");
    // wallet: the MetaMask account that holds the seller's name and signs its ENS records.
    return { name: file.name, account: privateKeyToAccount(file.privateKey), wallet: file.approval.owner };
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
   * Without a source, Claude Code's and Codex's chats are listed together (BMC-78).
   */
  async function importChats(label: string, title?: string, chats?: string[], folder?: string, source?: SourceId) {
    const id = listingLabel(label);
    // Only this project's chats (the repo, its worktrees and subfolders), unless the user names another folder.
    const root = folder ? path.resolve(repo, folder) : repo;
    const found = (await discoverChats({ repoRoot: root, ...(source ? { source } : {}) })).chats;
    if (!chats?.length) {
      const redaction = { repoRoot: root, manualRedactions: loadManualRedactions(path.join(root, "data", "redactions.json")) };
      const listed = found
        .map((chat) => ({ chat, stat: fs.statSync(chat.transcriptPath) }))
        .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs)
        .slice(0, MAX_LISTED_CHATS)
        .map(({ chat, stat }) => {
          const title = chatTitle(chat, redaction);
          return { id: chat.chatHash, ...(title ? { title } : {}), source: chat.source, lastActive: stat.mtime.toISOString(), sizeKb: Math.round(stat.size / 1024) };
        });
      return {
        chats: listed,
        ...(found.length > listed.length ? { more: found.length - listed.length } : {}),
        next: "Nothing was imported. Ask the user which of these chats belong in the listing, then call import again with their ids in chats. Each chat costs model calls.",
      };
    }
    const picked = [...new Set(chats)].map((want) => found.find((chat) => chat.sessionId === want || chat.chatHash === want) ?? want);
    const unknown = picked.filter((chat) => typeof chat === "string");
    if (unknown.length > 0) throw new Error(`Not chats of this project: ${unknown.join(", ")}. Call import without chats to list them.`);

    const { name, account } = await seller();
    const modelCall = deps.modelCall ?? createBrowserModelCaller({ apiUrl: await buyer.api(), seller: name, account, fetchFn: deps.fetchFn });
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
        const parsed = parseChatFileWithMeta(chat.transcriptPath, { sessionId: chat.sessionId, projectId: chat.projectId, repoRoot: root, synthetic: false, source: chat.source });
        try {
          // Only messages no earlier import read are redacted and extracted, a chunk at a time (BMC-79), so a chat already
          // imported into another listing costs nothing here: its nodes move with review_move instead.
          const imported = await importChat(db, parsed, { repoRoot: root, ...settings, listing: id, ...(title?.trim() ? { listingTitle: title.trim() } : {}), modelCall, fetchFn: deps.fetchFn });
          results.push({
            chat: chat.chatHash,
            nodes: imported.nodes.length,
            ...(imported.newTurns === 0
              ? { note: "Already imported, with no new messages, so nothing was read. To put its nodes in this listing, move them with review_move." }
              : imported.nodes.length === 0 ? { note: "The model found no decisions, dead ends or fixes in its new messages." } : {}),
            modelTokens: imported.usage.inputTokens + imported.usage.outputTokens,
            ...(imported.reviewError ? { warning: `Part of it fell back to rules-only redaction: ${imported.reviewError}` } : {}),
          });
        } catch (error) {
          if (!(error instanceof ImportRefused)) throw error;
          results.push({ chat: chat.chatHash, refused: `${error.message} Add rules to data/redactions.json and import it again; the chunks before it are saved.` });
        }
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

  /** Without a listing: every draft listing with its review counts. With one: its next proposed nodes, each with its quotes. */
  async function reviewList(label?: string) {
    return withDb((db) => {
      if (!label) {
        const listings = listListingReviews(db).map((row) => ({ listing: row.label, title: `${row.synthetic ? "[Synthetic] " : ""}${row.title}`, proposed: row.proposed, approved: row.approved, rejected: row.rejected }));
        return { listings, next: listings.length ? "Call review_list with a listing to see its proposed nodes." : "No draft listings in this project yet. Call import to start one." };
      }
      const id = listingLabel(label);
      const items = proposedNodes(db, id);
      return {
        listing: id,
        proposed: items.length,
        nodes: items.slice(0, MAX_REVIEW_NODES).map(({ node, quotes, leaks }) => ({
          id: node.id,
          type: node.type,
          title: node.title,
          ...(node.synthetic ? { synthetic: true } : {}),
          body: node.body,
          // Published with the node, so the user sees each one exactly as it will go out.
          quotes: quotes.map((row) => ({ chat: row.chatHash, quote: row.quote, ...(row.marks.length ? { redacted: row.marks } : {}) })),
          ...(leaks.length ? { cannotApprove: `The leak scanner still finds: ${leaks.join("; ")}. Reject it.` } : {}),
        })),
        next: items.length
          ? `Show the user each node's title, body and quotes, and ask which to approve and which to reject. Never approve without the user's yes. The listing's own node (id ${id}) must be approved too, or publish refuses.`
          : `Nothing left to review. Call publish with ${id} when the user is ready.`,
      };
    });
  }

  /**
   * Approves or rejects the listed nodes, all or nothing: a node that isn't in the listing changes nothing. Approving a
   * node the leak scanner still flags is refused for that node only.
   */
  async function reviewSet(label: string, nodeIds: string[], status: "approved" | "rejected") {
    const id = listingLabel(label);
    return withDb((db) => {
      if (status === "rejected") {
        rejectNodes(db, id, nodeIds);
        return { listing: id, rejected: nodeIds, stillProposed: proposedNodes(db, id).length };
      }
      const refused: string[] = [];
      withTransaction(db, () => {
        for (const nodeId of nodeIds) {
          try {
            setReviewStatus(db, id, nodeId, "approved");
          } catch (error) {
            if (!(error instanceof ReviewRefused)) throw error; // an unknown node rolls back the whole call
            refused.push(error.message);
          }
        }
      });
      return { listing: id, approved: nodeIds.length - refused.length, ...(refused.length ? { refused } : {}), stillProposed: proposedNodes(db, id).length };
    });
  }

  /** Moves nodes to another listing: a chat is imported once, and its nodes go to the listings they belong to. */
  async function reviewMove(nodeIds: string[], to: string) {
    const id = listingLabel(to);
    return withDb((db) => {
      moveNodes(db, nodeIds, id);
      return { moved: nodeIds, listing: id, stillProposed: proposedNodes(db, id).length, next: `Call review_list with ${id} to review them there.` };
    });
  }

  /** A project's members from ENS, or null when the name has no members record (so it isn't a project). */
  async function members(project: string): Promise<string[] | null> {
    const record = await deps.ens.text(project, RECORD_KEYS.members);
    return record === null ? null : record.split(",").map((name) => name.trim().toLowerCase()).filter(Boolean);
  }

  /**
   * The node ids the store holds for this listing, read from its free preview; none when it isn't published.
   * shortcut: local until BMC-63's shared overwrite helper lands in @buymychat/vault/core; swap this for it then.
   */
  async function publishedNodeIds(apiUrl: string, listing: string): Promise<string[]> {
    const response = await deps.fetchFn(`${apiUrl}/api/l/${listing}/preview`, { signal: AbortSignal.timeout(30_000) });
    if (response.status === 404) return [];
    if (!response.ok) throw new Error(`Couldn't read what ${listing} has published (HTTP ${response.status}), so nothing was published. Try again.`);
    const body = (await response.json()) as { nodes?: Array<{ id?: unknown }> };
    return (body.nodes ?? []).map((node) => String(node.id));
  }

  /**
   * The MetaMask step that writes ENS records from the seller's own wallet (BMC-60): a local page that sends the calls
   * on Sepolia. It returns the link at once; the page stays up until the transactions are mined.
   */
  async function signingLink(title: string, calls: EnsCall[], wallet: Address): Promise<string> {
    if (calls.length === 0) return `${title}: nothing to change on ENS.`;
    const url = await new Promise<string>((resolve, reject) => {
      sign({ title, calls, wallet, onUrl: resolve, log }).then(
        (hashes) => log(`${title}: done, ${hashes.length} transaction(s) on Sepolia: ${hashes.join(", ")}`),
        (error: Error) => (reject(error), log(`${title} ended: ${error.message}`)),
      );
    });
    return `${title}: open ${url} in the browser that has MetaMask, on ${wallet}. It sends ${calls.length} transaction(s) on Sepolia, each for a little Sepolia ETH.`;
  }

  /**
   * Publishes the listing's approved nodes, then asks MetaMask for its ENS records. A publish replaces the whole listing,
   * so when the store holds nodes this draft lacks, it stops and asks first; replace: true goes ahead.
   */
  async function publish(input: { listing: string; project?: string; tags?: string[]; replace?: boolean } & Prices & Extras) {
    const id = listingLabel(input.listing);
    checkPrices(input);
    const tags = (input.tags ?? []).map((tag) => tag.replace(/,/g, " ").trim()).filter(Boolean);
    const { name, account, wallet } = await seller();
    const listing = `${id}.${name}`;
    if (await members(listing)) throw new Error(`${listing} is a project, so it can't also be a listing. Pick another label.`);
    let project: string | undefined;
    if (input.project?.trim()) {
      project = normalize(input.project.trim());
      const list = await members(project);
      if (!list) throw new Error(`${project} isn't a project: it has no ${RECORD_KEYS.members} record in ENS. Create it with project_create, or publish without a project.`);
      if (!list.includes(name)) throw new Error(`${name} isn't a member of ${project}. One of its owners must add you with project_members first.`);
    }
    // No project is "" since BMC-60 made the project optional.
    const body = await withDb((db) => buildPublishBody(db, id, { seller: name, project: project ?? "" }));
    const apiUrl = await buyer.api();
    const records = {
      seller: name,
      label: id,
      title: body.nodes.find((node) => node.id === id)?.title ?? id,
      askPriceUsd: input.askPrice,
      packPriceUsd: input.packPrice,
      chatsPriceUsd: input.chatsPrice,
      tags,
      synthetic: body.synthetic,
      ...(project ? { project } : {}),
      github: input.github,
      links: input.links,
      apiUrl,
    };
    listingTexts(records); // checks prices and links before anything is published
    const draft = new Set(body.nodes.map((node) => node.id));
    const lost = (await publishedNodeIds(apiUrl, listing)).filter((nodeId) => !draft.has(nodeId));
    if (lost.length > 0 && !input.replace) {
      return {
        listing,
        published: false,
        warning: `${listing} is already published with ${lost.length} node(s) that this draft doesn't have. Publishing replaces the whole listing, so they would be removed.`,
        next: "Ask the user whether to replace the published listing. Only if they say yes, call publish again with replace: true.",
      };
    }
    const result = await postToApi<Record<string, unknown>>(apiUrl, "/api/publish", await signPublish(body, account), deps.fetchFn);
    // After the API publish, never before: a failed publish must leave ENS untouched (BMC-60).
    const ens = await listingRecordCalls(records, { client: ensClient, wallet })
      .then(({ calls }) => signingLink(`Write ${listing}'s ENS records`, calls, wallet))
      .catch((error: Error) => `Published, but its ENS records weren't started: ${error.message} Call publish again to retry; the same nodes publish again without a warning.`);
    return {
      listing,
      published: true,
      nodes: body.nodes.length,
      ...(body.synthetic ? { synthetic: true } : {}),
      page: `${new URL(apiUrl).origin}/l/${listing}`,
      api: result,
      ens,
      ...(!input.askPrice && !input.packPrice && !input.chatsPrice ? { note: "No price is set, so nothing is for sale yet. Set prices with price." } : {}),
    };
  }

  /**
   * Changes a listing's prices, and its GitHub repo or links, on ENS: the MetaMask link, and nothing else (no payout:
   * sales pay the seller's name). A price that isn't given, or equals its current value, isn't written; "" takes that
   * product off sale. With nothing to change it refuses, so the seller never pays gas for a no-op.
   */
  async function price(input: { listing: string } & Prices & Extras) {
    checkPrices(input);
    const { name, wallet } = await seller();
    const listing = `${listingLabel(input.listing)}.${name}`;
    if ([input.askPrice, input.packPrice, input.chatsPrice, input.github, input.links].every((value) => value === undefined)) {
      throw new Error("Give at least one price (askPrice, packPrice, chatsPrice), github or links.");
    }
    const current = await buyer.prices(listing);
    // undefined leaves a record as it is (priceCalls), so only real changes are sent.
    const changed = (given: string | undefined, now: string | undefined) =>
      given === undefined || (given === "" ? !now : now !== undefined && Number(given) === Number(now)) ? undefined : given;
    const prices = { askPriceUsd: changed(input.askPrice, current.ask), packPriceUsd: changed(input.packPrice, current.pack), chatsPriceUsd: changed(input.chatsPrice, current.chats) };
    const calls = Object.values(prices).some((usd) => usd !== undefined) ? await priceCalls(listing, prices, { client: ensClient }) : [];
    const extras = {
      ...(input.github !== undefined ? { [RECORD_KEYS.github]: checkGithub(input.github) } : {}),
      ...(input.links !== undefined ? { [RECORD_KEYS.links]: checkLinks(input.links) } : {}),
    };
    if (Object.keys(extras).length > 0) calls.push(setTextsCall((await locateName(ensClient, listing)).resolver, listing, extras));
    if (calls.length === 0) throw new Error(`Nothing to change: ${listing} already has these prices. No transaction was built.`);
    return signingLink(`Change ${listing}'s prices`, calls, wallet);
  }

  /** Member names, normalized; each must be a seller's <label>.buymychat.eth. */
  function memberNames(names: string[] = []): string[] {
    return names.map((given) => {
      const member = normalize(given.trim());
      if (!/^[^.]+\.buymychat\.eth$/.test(member)) throw new Error(`Members are sellers' <label>.buymychat.eth names, not "${given}".`);
      return member;
    });
  }

  /** Creates <label>.<seller> as a project, with the seller as its first member. Refuses a name that's already a listing. */
  async function projectCreate(input: { label: string; description?: string; members?: string[] } & Extras) {
    const { name, wallet } = await seller();
    const label = listingLabel(input.label, "project");
    const project = `${label}.${name}`;
    if (await members(project)) throw new Error(`${project} is already a project. Change its members with project_members.`);
    const apiUrl = await buyer.api();
    const { calls } = await projectRecordCalls(
      { seller: name, label, description: input.description?.trim() || label, members: memberNames(input.members), github: input.github, links: input.links, apiUrl },
      { client: ensClient, wallet, isListing: listingExistsVia(apiUrl, deps.fetchFn) },
    );
    return signingLink(`Create the project ${project}`, calls, wallet);
  }

  /** Rewrites a project's members list. Any owner of the project signs it in MetaMask. */
  async function projectMembers(input: { project: string; add?: string[]; remove?: string[] }) {
    const project = normalize(input.project.trim());
    const current = await members(project);
    if (!current) throw new Error(`${project} isn't a project: it has no ${RECORD_KEYS.members} record in ENS.`);
    const remove = new Set(memberNames(input.remove));
    const next = [...new Set([...current, ...memberNames(input.add)])].filter((member) => !remove.has(member));
    if (next.length === 0) throw new Error("A project needs at least one member.");
    // Any owner of the project signs: the seller's wallet is asked, and MetaMask refuses one that can't change it.
    return signingLink(`Change ${project}'s members (${current.join(", ")} → ${next.join(", ")})`, await membersCalls(project, next, { client: ensClient }), (await seller()).wallet);
  }

  /**
   * Takes a listing, or one chat from its Chats, off sale (BMC-80), signed by this device. With clearRecords it also
   * returns the MetaMask link that empties the listing's ENS records; our API refuses a withdrawn listing either way.
   */
  async function withdraw(label: string, chat?: string, clearRecords = false) {
    const { name, account, wallet } = await seller();
    const listing = `${listingLabel(label)}.${name}`;
    const result = await postToApi<Record<string, unknown>>(await buyer.api(), "/api/withdraw", await signWithdraw({ seller: name, listing, chat: chat?.trim() }, account), deps.fetchFn);
    return {
      ...result,
      withdrawn: chat?.trim() ? `chat ${chat.trim()} of ${listing}` : listing,
      ens: clearRecords && !chat?.trim()
        ? await signingLink(`Clear ${listing}'s ENS records`, await clearListingCalls(listing, { client: ensClient }), wallet)
        : "Its ENS records stay. Our API refuses it either way.",
    };
  }

  /** The seller's published listings (BMC-61), each with the products it sells at their ENS prices. */
  async function myListings() {
    const { name } = await seller();
    const { listings } = await buyer.getJson<{ listings: Array<Record<string, unknown>> }>(`${await buyer.api()}/api/listings?seller=${encodeURIComponent(name)}`);
    return {
      seller: name,
      listings: await Promise.all(
        listings.map(async (row) => ({
          listing: row.listing,
          title: `${row.synthetic === true ? "[Synthetic] " : ""}${String(row.title ?? "")}`,
          ...(row.project ? { project: row.project } : {}),
          nodes: row.nodeCount,
          pricesUsd: await buyer.prices(String(row.listing)),
          publishedAt: row.publishedAt,
        })),
      ),
    };
  }

  /** The seller's settled sales (BMC-61), newest first, each with its HashScan link. Counts and links only: no revenue. */
  async function sales(label?: string) {
    const { name } = await seller();
    const params = new URLSearchParams({ seller: name, ...(label ? { listing: `${listingLabel(label)}.${name}` } : {}) });
    const body = await buyer.getJson<{ sales: Array<Record<string, unknown>> }>(`${await buyer.api()}/api/sales?${params}`);
    return {
      seller: name,
      count: body.sales.length,
      sales: body.sales.map((sale) => ({ listing: sale.listing, product: sale.kind, at: sale.createdAt, hashscan: sale.hashscan })),
    };
  }

  /** What a seller tool signs and sends with: the seller's name, this device's key, our API and the project folder (BMC-67's Chats tools too). */
  const credentials = async () => ({ ...(await seller()), apiUrl: await buyer.api(), repo });

  return { credentials, importChats, reviewList, reviewSet, reviewMove, publish, price, projectCreate, projectMembers, withdraw, myListings, sales };
}
