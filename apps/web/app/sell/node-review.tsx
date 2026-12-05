"use client";

import { useState } from "react";
import { CHATS_LICENCE, CHATS_LICENCE_TEXT, type NodeStatus } from "@buymychat/vault/core";
import { NodeTypeChip, SyntheticBadge } from "@/components/ui/domain";
import { PartnerLogo } from "@/components/PartnerLogo";
import { READY } from "@/lib/sell-deps";
import type { DraftChat, ListingDraft, ReviewNode } from "@/lib/sell-drafts";
import styles from "./sell.module.css";

const GROUPS: Array<{ type: ReviewNode["type"]; label: string }> = [
  { type: "decision", label: "Decisions" },
  { type: "dead_end", label: "Dead ends" },
  { type: "fix", label: "Fixes" },
  { type: "problem", label: "Problems" },
  { type: "file", label: "Files" },
  { type: "library", label: "Libraries" },
  { type: "commit", label: "Commits" },
];

type NodePatch = Partial<Pick<ReviewNode, "title" | "body" | "status">>;

function StatusTag({ status }: { status: NodeStatus }) {
  return <span className={status === "approved" ? styles.reviewApproved : status === "rejected" ? styles.reviewRejected : styles.reviewProposed}>{status.toUpperCase()}</span>;
}

function NodeCard({ node, draft, others, onPatch, onMove }: {
  node: ReviewNode;
  draft: ListingDraft;
  others: ListingDraft[];
  onPatch: (patch: NodePatch) => void;
  onMove: (to: string) => void;
}) {
  const quotes = draft.provenance.filter((row) => row.nodeId === node.id && row.quote);
  return (
    <section className={node.status === "rejected" ? styles.reviewNodeOff : styles.reviewNode}>
      <div className={styles.reviewHeader}>
        <NodeTypeChip type={node.type} />
        <StatusTag status={node.status} />
        {node.synthetic ? <SyntheticBadge /> : null}
        {others.length ? (
          <select className={styles.moveSelect} value="" aria-label="Move to another listing" onChange={(event) => event.target.value && onMove(event.target.value)}>
            <option value="">Move to…</option>
            {others.map((listing) => <option key={listing.label} value={listing.label}>{listing.title}</option>)}
          </select>
        ) : null}
      </div>
      <input className={styles.nodeTitle} value={node.title} maxLength={160} aria-label="Title" onChange={(event) => onPatch({ title: event.target.value })} />
      <textarea className={styles.reviewBody} value={node.body} maxLength={5000} aria-label="Body" onChange={(event) => onPatch({ body: event.target.value })} />
      {quotes.length ? (
        <details className={styles.evidenceDetails}>
          <summary>{quotes.length} {quotes.length === 1 ? "quote" : "quotes"} that will be published</summary>
          {quotes.slice(0, 5).map((row, index) => <blockquote key={row.messageId + index}>{row.quote}</blockquote>)}
        </details>
      ) : null}
      <div className={styles.reviewActions}>
        <button type="button" className={node.status === "approved" ? styles.approveSelected : styles.secondaryButton} onClick={() => onPatch({ status: "approved" })}>Approve</button>
        <button type="button" className={node.status === "rejected" ? styles.rejectSelected : styles.textButton} onClick={() => onPatch({ status: "rejected" })}>Reject</button>
      </div>
    </section>
  );
}

type BuiltChat = { jsonl: string; sha256: string };

/**
 * "Also sell the full chat" (BMC-67): sold whole, so the seller is told that plainly, reads the licence, sees the exact
 * file and its sha256, and confirms everyone in the chat agreed. The approval is that hash.
 */
function FullChatOption({ chat, busy, onBuild, onApprove, onDrop }: {
  chat: DraftChat;
  busy: boolean;
  onBuild: () => Promise<BuiltChat | null>;
  onApprove: (built: BuiltChat, consent: string) => void;
  onDrop: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [built, setBuilt] = useState<BuiltChat | null>(null);
  const [consent, setConsent] = useState("");
  if (!READY.chatUpload) {
    return <span className={styles.comingSoon} title="Selling full chats lands with BMC-49 part 2.">Also sell the full chat · coming soon</span>;
  }
  if (chat.fullChat) {
    return (
      <span className={styles.fullChatOn}>
        ✓ Full chat approved · {Math.ceil(chat.fullChat.jsonl.length / 1024)} KB · <code title={chat.fullChat.sha256}>sha256 {chat.fullChat.sha256.slice(0, 12)}…</code>
        <button type="button" className={styles.textButton} onClick={onDrop}>Don&apos;t sell it</button>
      </span>
    );
  }
  if (!open) return <label className={styles.checkLabel}><input type="checkbox" checked={false} onChange={() => setOpen(true)} /> Also sell the full chat</label>;
  return (
    <div className={styles.fullChatBox}>
      <p><b>The whole chat is sold</b>, including any parts about other work: another listing, a client or a private project. Third-party tool output is dropped, every turn is checked by the model, and the leak scanner must find nothing.</p>
      <details className={styles.licence}>
        <summary>Licence buyers get: {CHATS_LICENCE}</summary>
        <pre>{CHATS_LICENCE_TEXT}</pre>
      </details>
      {built ? (
        <>
          <p className={styles.builtFile}>
            File to approve: <b>{Math.ceil(new TextEncoder().encode(built.jsonl).length / 1024)} KB</b>, {built.jsonl.trim().split("\n").length} record(s)<br />
            sha256 <code>{built.sha256}</code>
          </p>
          <details className={styles.licence}><summary>Read the exact file</summary><pre>{built.jsonl.slice(0, 20000)}{built.jsonl.length > 20000 ? "\n…" : ""}</pre></details>
          <label className={styles.field}>
            <span>Everyone in this chat agreed to sell it <small>their names, comma separated</small></span>
            <input value={consent} onChange={(event) => setConsent(event.target.value)} placeholder="Kunal Shah" />
          </label>
        </>
      ) : null}
      <div className={styles.actionRow}>
        {built ? (
          <button type="button" className={styles.secondaryButton} disabled={!consent.trim()} onClick={() => onApprove(built, consent.trim())}>Approve this exact file</button>
        ) : (
          <button type="button" className={styles.secondaryButton} disabled={busy} onClick={() => void onBuild().then((result) => result && setBuilt(result))}>{busy ? "Checking every turn…" : "Build the file"}</button>
        )}
        <button type="button" className={styles.textButton} onClick={() => { setOpen(false); setBuilt(null); }}>Cancel</button>
      </div>
    </div>
  );
}

/** Review: approve, reject and edit the listing's nodes, move them between listings, and opt chats in for Chats. */
export default function NodeReview({ draft, listings, chats, busy, onPatchNode, onApproveAll, onMove, onBuildFullChat, onApproveFullChat, onDropFullChat }: {
  draft: ListingDraft;
  listings: ListingDraft[];
  chats: DraftChat[];
  busy: string;
  onPatchNode: (nodeId: string, patch: NodePatch) => void;
  onApproveAll: () => void;
  onMove: (nodeId: string, to: string) => void;
  onBuildFullChat: (chat: DraftChat) => Promise<BuiltChat | null>;
  onApproveFullChat: (chat: DraftChat, built: BuiltChat, consent: string) => void;
  onDropFullChat: (chat: DraftChat) => void;
}) {
  const root = draft.nodes.find((node) => node.id === draft.rootId);
  const others = listings.filter((listing) => listing.label !== draft.label);
  const knowledge = draft.nodes.filter((node) => node.id !== draft.rootId && node.type !== "chat");
  const approved = knowledge.filter((node) => node.status === "approved").length;
  const chatNode = (hash: string) => draft.nodes.find((node) => node.type === "chat" && node.data.chatHash === hash);

  if (!knowledge.length) return null;
  return (
    <article className={styles.panel} id="sell-review">
      <div className={styles.panelHead}>
        <div><p className={styles.kicker}>Step 3</p><h2>Review what we found</h2></div>
        <button type="button" className={styles.secondaryButton} onClick={onApproveAll} disabled={approved === knowledge.length}>Approve all {knowledge.length}</button>
      </div>
      <p className={styles.panelIntro}>Only approved nodes, the links between them and their quotes are published. {approved} of {knowledge.length} approved.</p>

      {root ? (
        <section className={styles.reviewFeature}>
          <div className={styles.reviewHeader}><span className={styles.nodeType}>Listing</span><StatusTag status={root.status} /></div>
          <input className={styles.nodeTitle} value={root.title} maxLength={120} aria-label="Listing title" onChange={(event) => onPatchNode(root.id, { title: event.target.value, status: "approved" })} />
          <small className={styles.tinyNote}>The title buyers see. You can change it any time; the label <code>{draft.label}</code> stays.</small>
        </section>
      ) : null}

      <h3 className={styles.groupTitle}>Chats</h3>
      <div className={styles.chatCards}>
        {chats.map((chat) => {
          const node = chatNode(chat.chatHash);
          return (
            <div key={chat.chatHash} className={styles.chatCard}>
              <div className={styles.reviewHeader}>
                <PartnerLogo name="claude" size={16} />
                <b>{node?.title || chat.title}</b>
                {node ? <StatusTag status={node.status} /> : null}
                {chat.synthetic ? <SyntheticBadge /> : null}
              </div>
              <div className={styles.reviewActions}>
                {node ? (
                  <>
                    <button type="button" className={node.status === "approved" ? styles.approveSelected : styles.secondaryButton} onClick={() => onPatchNode(node.id, { status: "approved" })}>Approve</button>
                    <button type="button" className={node.status === "rejected" ? styles.rejectSelected : styles.textButton} onClick={() => onPatchNode(node.id, { status: "rejected" })}>Reject</button>
                  </>
                ) : <small className={styles.tinyNote}>Not extracted yet.</small>}
                <FullChatOption chat={chat} busy={busy === `full:${chat.chatHash}`} onBuild={() => onBuildFullChat(chat)} onApprove={(built, consent) => onApproveFullChat(chat, built, consent)} onDrop={() => onDropFullChat(chat)} />
              </div>
            </div>
          );
        })}
      </div>

      {GROUPS.map((group) => {
        const nodes = knowledge.filter((node) => node.type === group.type);
        if (!nodes.length) return null;
        return (
          <div key={group.type}>
            <h3 className={styles.groupTitle}>{group.label} <small>{nodes.length}</small></h3>
            <div className={styles.reviewList}>
              {nodes.map((node) => (
                <NodeCard key={node.id} node={node} draft={draft} others={others} onPatch={(patch) => onPatchNode(node.id, patch)} onMove={(to) => onMove(node.id, to)} />
              ))}
            </div>
          </div>
        );
      })}
    </article>
  );
}
