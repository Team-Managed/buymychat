"use client";

import { useEffect, useState } from "react";
import { createBrowserModelCaller, extractChat, redactChat, scanForLeaks, type NodeStatus, type NodeType } from "@buymychat/vault/core";
import { privateKeyToAccount } from "viem/accounts";
import type { BrowserDevice } from "@buymychat/wallet/browser";
import { PartnerLogo } from "@/components/PartnerLogo";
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
import ImportStep, { formatTokens, type ImportTarget, type ReadChat } from "./import-step";
import RedactionReview, { finalTurns } from "./redaction-review";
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

  async function importChats(picked: ReadChat[], target: ImportTarget) {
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
        draft = {
          ...draft,
          updatedAt: new Date().toISOString(),
          nodes: uniqueBy([...draft.nodes, chatNode, ...result.nodes.map(reviewNode)], (node) => node.id),
          edges: uniqueBy([...draft.edges, ...result.edges, { src: draft.rootId, dst: chatNode.id, type: "BUILT_IN" as const }], (e) => `${e.src}|${e.dst}|${e.type}`),
          provenance: [...draft.provenance.filter((row) => row.chatHash !== chat.chatHash), ...result.provenance],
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

      {active ? (
        <article className={styles.panel}>
          <div className={styles.panelHead}>
            <div><p className={styles.kicker}>{active.label}.{seller}</p><h2>{active.title}</h2></div>
          </div>
          <ul className={styles.listingChats}>
            {activeChats.map((chat) => (
              <li key={chat.chatHash}><PartnerLogo name="claude" size={14} /> {chat.title} <small>{chat.turnCount} turns · {formatTokens(chat.tokens)} tokens</small></li>
            ))}
          </ul>
        </article>
      ) : null}

      {activeChats.length ? <RedactionReview key={activeLabel} chats={activeChats} onEdit={editRedaction} /> : null}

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
