import type {
  EdgeType,
  NodeStatus,
  NodeType,
  ParsedChat,
  RedactedChatMeta,
  RedactionEdits,
  RedactionSpan,
  Turn,
} from "@buymychat/vault/core";

export type { RedactionEdits };

// Drafts for /sell live in this browser's IndexedDB, so a reload or a closed tab loses nothing (BMC-63). Raw chats are
// kept here too, because the redaction review and "Also sell the full chat" need them; they never leave the browser.

export type ReviewNode = {
  id: string;
  type: NodeType;
  title: string;
  body: string;
  status: NodeStatus;
  synthetic: boolean;
  data: Record<string, unknown>;
  createdAt: string;
};

export type DraftEdge = { src: string; dst: string; type: EdgeType };
export type DraftQuote = { nodeId: string; chatHash: string; messageId: string; quote: string | null };

export type PublishSettings = {
  project: string;
  askPrice: string;
  packPrice: string;
  chatsPrice: string;
  tags: string;
  github: string;
  links: Array<{ label: string; url: string }>;
};

/** One chat in this browser: its raw turns, its redaction and the seller's edits to it. */
export type DraftChat = {
  chatHash: string;
  listing: string;
  fileName: string;
  title: string;
  startedAt: string;
  turnCount: number;
  tokens: number;
  synthetic: boolean;
  parsed: ParsedChat;
  redaction: { meta: RedactedChatMeta; turns: Turn[]; spans: RedactionSpan[]; unreviewedTurnIds: string[]; reviewError?: string };
  edits: RedactionEdits;
  extracted: boolean;
  /** "Also sell the full chat": the approved export, uploaded after the publish (BMC-49 PR 2, BMC-67). */
  fullChat?: { sha256: string; jsonl: string; consent: string; approvedAt: string };
};

/** One listing draft. Its label is its id, set at the first import (Agent context §9). */
export type ListingDraft = {
  label: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  rootId: string;
  nodes: ReviewNode[];
  edges: DraftEdge[];
  provenance: DraftQuote[];
  settings: PublishSettings;
  published?: { listing: string; contentHash: string; at: string; recordsReady: boolean };
};

export const DEFAULT_SETTINGS: PublishSettings = {
  project: "",
  askPrice: "0.05",
  packPrice: "1.00",
  chatsPrice: "",
  tags: "",
  github: "",
  links: [],
};

const DATABASE = "buymychat-sell";
const LISTINGS = "listings";
const CHATS = "chats";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(LISTINGS, { keyPath: "label" });
      request.result.createObjectStore(CHATS, { keyPath: "chatHash" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("This browser couldn't open its draft store."));
  });
}

async function run<T>(stores: string[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      const request = work(tx);
      tx.oncomplete = () => resolve(request ? request.result : undefined);
      tx.onerror = () => reject(tx.error ?? new Error("The draft store refused the change."));
      tx.onabort = () => reject(tx.error ?? new Error("The draft change was cancelled."));
    });
  } finally {
    db.close();
  }
}

export async function loadDrafts(): Promise<{ listings: ListingDraft[]; chats: DraftChat[] }> {
  const [listings, chats] = await Promise.all([
    run<ListingDraft[]>([LISTINGS], "readonly", (tx) => tx.objectStore(LISTINGS).getAll()),
    run<DraftChat[]>([CHATS], "readonly", (tx) => tx.objectStore(CHATS).getAll()),
  ]);
  return {
    // Drafts saved before BMC-79 give the top node the type feature.
    listings: (listings ?? [])
      .map((draft) => ({ ...draft, nodes: draft.nodes.map((node) => ((node.type as string) === "feature" ? { ...node, type: "listing" as const } : node)) }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    chats: chats ?? [],
  };
}

export async function saveDrafts(listings: ListingDraft[], chats: DraftChat[]): Promise<void> {
  await run([LISTINGS, CHATS], "readwrite", (tx) => {
    for (const listing of listings) tx.objectStore(LISTINGS).put(listing);
    for (const chat of chats) tx.objectStore(CHATS).put(chat);
  });
}

export async function deleteListingDraft(label: string, chatHashes: string[]): Promise<void> {
  await run([LISTINGS, CHATS], "readwrite", (tx) => {
    tx.objectStore(LISTINGS).delete(label);
    for (const hash of chatHashes) tx.objectStore(CHATS).delete(hash);
  });
}

export async function deleteAllDrafts(): Promise<void> {
  await run([LISTINGS, CHATS], "readwrite", (tx) => {
    tx.objectStore(LISTINGS).clear();
    tx.objectStore(CHATS).clear();
  });
}

/** A valid ENS label: lowercase letters, digits and inner hyphens (the same check the record writer makes). */
export function isListingLabel(label: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label);
}

export function labelFromTitle(title: string): string {
  return title.toLowerCase().trim().replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 63).replace(/-$/, "");
}

/**
 * What `POST /api/publish` receives, and nothing else: approved nodes, the links between two approved nodes, and the
 * approved nodes' quotes. Everything else in the draft stays in this browser.
 */
export function publishBody(draft: ListingDraft, seller: string, listing: string, project: string) {
  const nodes = draft.nodes
    .filter((node) => node.status === "approved")
    .map(({ status: _status, synthetic: _synthetic, ...node }) => node);
  const ids = new Set(nodes.map((node) => node.id));
  return {
    seller,
    label: draft.rootId,
    project,
    listing,
    synthetic: draft.nodes.some((node) => node.synthetic),
    nodes,
    edges: draft.edges.filter((edge) => ids.has(edge.src) && ids.has(edge.dst)),
    provenance: draft.provenance.filter((row) => ids.has(row.nodeId)),
  };
}
