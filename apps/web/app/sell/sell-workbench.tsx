"use client";

import { useEffect, useRef, useState } from "react";
import { createBrowserModelCaller, exportChats, extractChat, redactChat, scanForLeaks, sha256Text, type NodeStatus, type NodeType } from "@buymychat/vault/core";
import { privateKeyToAccount } from "viem/accounts";
import type { BrowserDevice } from "@buymychat/wallet/browser";
import { publicApiBase } from "@/lib/public-api";
import {
  DEFAULT_SETTINGS,
  deleteAllDrafts,
  loadDrafts,
  saveDrafts,
  type DraftChat,
  type ListingDraft,
  type RedactionEdits,
  type ReviewNode,
} from "@/lib/sell-drafts";
import ImportStep, { type ImportTarget, type ReadChat } from "./import-step";
import RedactionReview, { finalTurns } from "./redaction-review";
import NodeReview from "./node-review";
import PublishStep from "./publish-step";
import DonePanel from "./done-panel";
import styles from "./sell.module.css";

export type Notice = { kind: "info" | "success" | "error"; text: string };

export function errorText(error: unknown, fallback = "Something went wrong."): string {
  const message = error instanceof Error ? error.message : fallback;
  // The model routes answer 503 at the daily token cap and 422 for input they won't take (Agent context §7.11).
  if (/HTTP (?:503|429)\b|daily limit|daily cap/i.test(message)) return "Today's model limit is reached. Try again tomorrow.";
  if (/\b422\b/.test(message)) return `The model route refused this input: ${message}`;
  return message;
}

/** The listing's top node, made from the title the seller typed. Its id is the label, as BMC-79 keys listings. */
export function rootNode(label: string, title: string, synthetic: boolean): ReviewNode {
  // Node type `feature` on main today; BMC-79 renames it `listing`. The page never calls it a feature.
  return { id: label, type: "feature", title, body: "", status: "approved", synthetic, data: {}, createdAt: new Date().toISOString() };
}

type NodeInput = { id: string; type: NodeType; title: string; body?: string; status?: NodeStatus; synthetic?: boolean; data?: Record<string, unknown>; createdAt?: string };

function reviewNode(node: NodeInput): ReviewNode {
  return {
    id: node.id,
    type: node.type,
    title: node.title,
    body: node.body ?? "",
    status: node.status === "approved" || node.status === "rejected" ? node.status : "proposed",
    synthetic: node.synthetic === true,
    data: node.data ?? {},
    createdAt: node.createdAt ?? new Date().toISOString(),
  };
}

function uniqueBy<T>(items: T[], key: (item: T) => string): T[] {
  return [...new Map(items.map((item) => [key(item), item])).values()];
}

export default function SellWorkbench({ seller, device }: { seller: string; device: BrowserDevice }) {
  const [listings, setListings] = useState<ListingDraft[]>([]);
  const [chats, setChats] = useState<DraftChat[]>([]);
  const [activeLabel, setActiveLabel] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  // The latest drafts, for long async steps: each save merges into what the seller has changed meanwhile.
  const listingsRef = useRef(listings);
  listingsRef.current = listings;

  useEffect(() => {
    let active = true;
    loadDrafts()
      .then((saved) => {
        if (!active) return;
        setListings(saved.listings);
        setChats(saved.chats);
        setActiveLabel(saved.listings[0]?.label ?? "");
      })
      .catch((error) => setNotice({ kind: "error", text: errorText(error, "Your saved drafts couldn't be read.") }))
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, []);

  /** Updates state and IndexedDB together, so a reload never loses a step. */
  async function persist(changedListings: ListingDraft[], changedChats: DraftChat[]) {
    const upsert = <T,>(current: T[], changed: T[], key: (item: T) => string) => {
      const keys = new Set(changed.map(key));
      return [...changed, ...current.filter((item) => !keys.has(key(item)))];
    };
    setListings((current) => upsert(current, changedListings, (l) => l.label).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
    setChats((current) => upsert(current, changedChats, (c) => c.chatHash));
    try {
      await saveDrafts(changedListings, changedChats);
    } catch (error) {
      setNotice({ kind: "error", text: errorText(error, "This browser couldn't save the draft.") });
    }
  }

  /** Model calls are signed by this browser's device key: no MetaMask popup per call (§7.15). */
  function modelCall() {
    return createBrowserModelCaller({ apiUrl: publicApiBase, owner: device.name!, account: privateKeyToAccount(device.privateKey) });
  }

  async function importChats(chosen: ReadChat[], target: ImportTarget) {
    // A chat is imported once: importing it again would overwrite its redaction edits, nodes and full-chat approval.
    const picked = chosen.filter((chat) => !chats.some((c) => c.chatHash === chat.chatHash));
    if (!picked.length) return;
    setBusy("import");
    try {
      const now = new Date().toISOString();
      const existing = listings.find((listing) => listing.label === target.label);
      const listing: ListingDraft = existing
        ? { ...existing, updatedAt: now }
        : {
            label: target.label,
            title: target.title,
            createdAt: now,
            updatedAt: now,
            rootId: target.label,
            nodes: [rootNode(target.label, target.title, picked.some((chat) => chat.synthetic))],
            edges: [],
            provenance: [],
            settings: DEFAULT_SETTINGS,
          };
      const imported: DraftChat[] = [];
      for (const [index, chat] of picked.entries()) {
        setNotice({ kind: "info", text: `Redacting chat ${index + 1} of ${picked.length}: rules here, then the model checks the redacted text…` });
        // Rules run first in this browser; only their output goes to the model. Turns it can't check keep the rules' result.
        const redaction = await redactChat(chat.parsed, { modelCall: modelCall() });
        imported.push({
          chatHash: chat.chatHash,
          listing: target.label,
          fileName: chat.fileName,
          title: chat.title,
          startedAt: chat.startedAt,
          turnCount: chat.turnCount,
          tokens: chat.tokens,
          synthetic: chat.synthetic,
          parsed: chat.parsed,
          redaction,
          edits: { added: [], restored: [] },
          extracted: false,
        });
      }
      await persist([listing], imported);
      setActiveLabel(listing.label);
      setNotice({ kind: "success", text: `Imported ${imported.length} into ${listing.label}. The raw files are still only in this browser.` });
      setTimeout(() => document.getElementById("sell-redaction")?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
    } catch (error) {
      setNotice({ kind: "error", text: errorText(error, "Import failed.") });
    } finally {
      setBusy("");
    }
  }

  /** Extracts nodes from the listing's new chats, one signed model call per chunk, and adds them to the draft. */
  async function extractNodes(listing: ListingDraft) {
    const pending = chats.filter((chat) => chat.listing === listing.label && !chat.extracted);
    setBusy("extract");
    let draft = listing;
    try {
      for (const [index, chat] of pending.entries()) {
        const turns = finalTurns(chat);
        const leaks = scanForLeaks(turns);
        if (leaks.length) throw new Error(`“${chat.title}” still has ${leaks.length} possible leak(s): ${leaks.slice(0, 2).join("; ")}. Remove them in step 2 first.`);
        setNotice({ kind: "info", text: `Finding decisions, dead ends and fixes in chat ${index + 1} of ${pending.length}…` });
        const result = await extractChat({ meta: chat.redaction.meta, turns }, { modelCall: modelCall(), featureId: listing.label });
        const chatNode = reviewNode(result.chatNode);
        const latest = listingsRef.current.find((l) => l.label === listing.label) ?? draft;
        draft = {
          ...latest,
          updatedAt: new Date().toISOString(),
          // Last one wins in uniqueBy: a node the seller already reviewed keeps their version.
          nodes: uniqueBy([...latest.nodes, chatNode, ...result.nodes.map(reviewNode), ...latest.nodes], (node) => node.id),
          edges: uniqueBy([...latest.edges, ...result.edges, { src: latest.rootId, dst: chatNode.id, type: "BUILT_IN" as const }], (e) => `${e.src}|${e.dst}|${e.type}`),
          provenance: [...latest.provenance.filter((row) => row.chatHash !== chat.chatHash), ...result.provenance],
        };
        // Saved per chat, so a failure on the third chat keeps the first two.
        await persist([draft], [{ ...chat, extracted: true }]);
      }
      setNotice({ kind: "success", text: `Found ${draft.nodes.length - 1} nodes. Review them below; nothing is published until you say so.` });
      document.getElementById("sell-review")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) {
      setNotice({ kind: "error", text: errorText(error, "Extraction failed.") });
    } finally {
      setBusy("");
    }
  }

  function patchNode(listing: ListingDraft, nodeId: string, patch: Partial<Pick<ReviewNode, "title" | "body" | "status">>) {
    const nodes = listing.nodes.map((node) => node.id === nodeId ? { ...node, ...patch } : node);
    const title = nodeId === listing.rootId && patch.title !== undefined ? patch.title : listing.title;
    void persist([{ ...listing, nodes, title, updatedAt: new Date().toISOString() }], []);
  }

  function approveAll(listing: ListingDraft) {
    const nodes = listing.nodes.map((node) => node.status === "proposed" ? { ...node, status: "approved" as const } : node);
    void persist([{ ...listing, nodes, updatedAt: new Date().toISOString() }], []);
  }

  /** Moves a node, its quotes and the links that still make sense to another listing draft (each node is in one listing). */
  function moveNode(from: ListingDraft, nodeId: string, toLabel: string) {
    const to = listings.find((listing) => listing.label === toLabel);
    const node = from.nodes.find((n) => n.id === nodeId);
    if (!to || !node || nodeId === from.rootId) return;
    const now = new Date().toISOString();
    const targetIds = new Set([...to.nodes.map((n) => n.id), nodeId]);
    const nextFrom: ListingDraft = {
      ...from,
      updatedAt: now,
      nodes: from.nodes.filter((n) => n.id !== nodeId),
      edges: from.edges.filter((e) => e.src !== nodeId && e.dst !== nodeId),
      provenance: from.provenance.filter((row) => row.nodeId !== nodeId),
    };
    const nextTo: ListingDraft = {
      ...to,
      updatedAt: now,
      nodes: uniqueBy([...to.nodes, node], (n) => n.id),
      edges: uniqueBy([...to.edges, ...from.edges.filter((e) => (e.src === nodeId || e.dst === nodeId) && targetIds.has(e.src) && targetIds.has(e.dst))], (e) => `${e.src}|${e.dst}|${e.type}`),
      provenance: [...to.provenance, ...from.provenance.filter((row) => row.nodeId === nodeId)],
    };
    void persist([nextFrom, nextTo], []);
    setNotice({ kind: "success", text: `Moved “${node.title}” to ${to.title}.` });
  }

  /** Builds the full-chat export (every turn model-checked, leak scan clean) for the seller to look at before approving. */
  async function buildFullChat(chat: DraftChat): Promise<{ jsonl: string; sha256: string } | null> {
    setBusy(`full:${chat.chatHash}`);
    try {
      const manualRedactions = chat.edits.added.map((text) => ({ pattern: text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), reason: "Removed by the seller" }));
      const { jsonl } = await exportChats(chat.parsed, { modelCall: modelCall(), manualRedactions });
      return { jsonl, sha256: sha256Text(jsonl) };
    } catch (error) {
      setNotice({ kind: "error", text: errorText(error, "The full chat couldn't be built.") });
      return null;
    } finally {
      setBusy("");
    }
  }

  /** The approval is the hash of that exact file: the server refuses it if it changed (§7.14 rule 5). */
  function approveFullChat(chat: DraftChat, built: { jsonl: string; sha256: string }, consent: string) {
    void persist([], [{ ...chat, fullChat: { ...built, consent, approvedAt: new Date().toISOString() } }]);
    setNotice({ kind: "success", text: "The full chat is approved. It goes up after the publish, in its own signed request." });
  }

  function editRedaction(chatHash: string, edits: RedactionEdits) {
    const chat = chats.find((c) => c.chatHash === chatHash);
    if (chat) void persist([], [{ ...chat, edits }]);
  }

  async function deleteDrafts() {
    if (!window.confirm("Delete every draft in this browser? Published listings stay published.")) return;
    await deleteAllDrafts().catch(() => undefined);
    setListings([]);
    setChats([]);
    setActiveLabel("");
    setNotice({ kind: "info", text: "Drafts deleted from this browser." });
  }

  const active = listings.find((listing) => listing.label === activeLabel) ?? null;
  const activeChats = chats.filter((chat) => chat.listing === activeLabel);

  if (!loaded) return <p className={styles.loadingLine} role="status">Opening your drafts…</p>;

  return (
    <div className={styles.workbench}>
      {listings.length ? (
        <nav className={styles.draftTabs} aria-label="Your listing drafts">
          {listings.map((listing) => (
            <button
              type="button"
              key={listing.label}
              className={listing.label === activeLabel ? styles.draftTabActive : styles.draftTab}
              aria-pressed={listing.label === activeLabel}
              onClick={() => setActiveLabel(listing.label)}
            >
              <b>{listing.title}</b>
              <small>{listing.label} · {chats.filter((chat) => chat.listing === listing.label).length} chats{listing.published ? " · published" : " · draft"}</small>
            </button>
          ))}
          <button type="button" className={styles.textButton} onClick={() => void deleteDrafts()}>Delete drafts</button>
        </nav>
      ) : null}

      <ImportStep
        seller={seller}
        listings={listings}
        chats={chats}
        activeLabel={activeLabel}
        busy={Boolean(busy)}
        onImport={(picked, target) => void importChats(picked, target)}
      />

      {activeChats.length ? <RedactionReview key={`redaction-${activeLabel}`} chats={activeChats} onEdit={editRedaction} /> : null}

      {active && activeChats.some((chat) => !chat.extracted) ? (
        <div className={styles.extractBar}>
          <div>
            <b>Ready to find what these chats figured out?</b>
            <small>Only the right-hand text goes to our model, signed by this browser. The result stays a draft here.</small>
          </div>
          <button type="button" className={styles.primaryButton} disabled={Boolean(busy)} onClick={() => void extractNodes(active)}>
            {busy === "extract" ? "Extracting…" : `Extract nodes from ${activeChats.filter((chat) => !chat.extracted).length} ${activeChats.filter((chat) => !chat.extracted).length === 1 ? "chat" : "chats"}`} <span>→</span>
          </button>
        </div>
      ) : null}

      {active ? (
        <NodeReview
          draft={active}
          listings={listings}
          chats={activeChats}
          busy={busy}
          onPatchNode={(nodeId, patch) => patchNode(active, nodeId, patch)}
          onApproveAll={() => approveAll(active)}
          onMove={(nodeId, to) => moveNode(active, nodeId, to)}
          onBuildFullChat={buildFullChat}
          onApproveFullChat={approveFullChat}
          onDropFullChat={(chat) => void persist([], [{ ...chat, fullChat: undefined }])}
        />
      ) : null}

      {active?.published?.recordsReady ? (
        <DonePanel draft={active} onNewListing={() => document.getElementById("sell-import")?.scrollIntoView({ behavior: "smooth", block: "start" })} />
      ) : null}

      {active && active.nodes.some((node) => node.status === "approved" && node.id !== active.rootId && node.type !== "chat") ? (
        <PublishStep
          key={`publish-${active.label}`}
          draft={active}
          chats={activeChats}
          seller={seller}
          device={device}
          onSettings={(patch) => void persist([{ ...active, settings: { ...active.settings, ...patch }, updatedAt: new Date().toISOString() }], [])}
          onPublished={(published) => {
            void persist([{ ...active, published }], []);
            if (published.recordsReady) setTimeout(() => document.getElementById("sell-done")?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
          }}
          onNotice={setNotice}
        />
      ) : null}

      {notice ? (
        <div className={`${styles.notice} ${styles[notice.kind]}`} role={notice.kind === "error" ? "alert" : "status"}>
          <span className={styles.noticeGlyph}>{notice.kind === "success" ? "✓" : notice.kind === "error" ? "!" : "i"}</span>
          <p>{notice.text}</p>
        </div>
      ) : null}
      <p className={styles.deviceNote}>Signed by this browser for {device.name}. No MetaMask popup until the ENS records.</p>
    </div>
  );
}
