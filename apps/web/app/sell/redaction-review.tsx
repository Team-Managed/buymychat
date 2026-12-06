"use client";

import { Fragment, useMemo, useState, type ReactNode } from "react";
import { applyRedactionEdits, markerOriginals, redactionMarkers, scanForLeaks, type Turn } from "@buymychat/vault/core";
import { PartnerLogo } from "@/components/PartnerLogo";
import { errorText } from "@/lib/sell-errors";
import type { DraftChat, RedactionEdits } from "@/lib/sell-drafts";
import styles from "./sell.module.css";

const PAGE = 60;

/** The chat as it will leave this browser: redaction plus the seller's own edits. */
export function finalTurns(chat: DraftChat): Turn[] {
  return applyRedactionEdits(chat.redaction.turns, chat.parsed.turns, chat.edits);
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Text with the seller's added strings shown as removable chips. */
function withAdded(text: string, added: string[], onRemove: (value: string) => void, key: string): ReactNode {
  const terms = added.filter((term) => term.trim().length > 1);
  if (!terms.length) return text;
  const parts = text.split(new RegExp(`(${terms.map(escapeRegExp).join("|")})`, "g"));
  return parts.map((part, index) => terms.includes(part) ? (
    <button type="button" key={`${key}-${index}`} className={styles.markManual} title={`You removed “${part}”. Click to keep it.`} onClick={() => onRemove(part)}>[REDACTED:manual]</button>
  ) : <Fragment key={`${key}-${index}`}>{part}</Fragment>);
}

function AfterText({ turn, raw, chat, reasons, onChange }: {
  turn: Turn;
  raw: Turn | undefined;
  chat: DraftChat;
  reasons: Map<string, string[]>;
  onChange: (edits: RedactionEdits) => void;
}) {
  const markers = redactionMarkers(turn.text);
  const originals = raw ? markerOriginals(raw.text, turn.text) : markers.map(() => null);
  const restored = new Set(chat.edits.restored.filter((r) => r.turnId === turn.id).map((r) => r.index));
  const removeAdded = (value: string) => onChange({ ...chat.edits, added: chat.edits.added.filter((term) => term !== value) });
  const toggle = (index: number) => onChange({
    ...chat.edits,
    restored: restored.has(index)
      ? chat.edits.restored.filter((r) => !(r.turnId === turn.id && r.index === index))
      : [...chat.edits.restored, { turnId: turn.id, index }],
  });

  const out: ReactNode[] = [];
  let cursor = 0;
  markers.forEach((marker, index) => {
    out.push(withAdded(turn.text.slice(cursor, marker.start), chat.edits.added, removeAdded, `${turn.id}-l${index}`));
    const kind = marker.marker.slice(1, -1).split(":")[1] ?? "";
    const why = (reasons.get(kind) ?? []).join(" · ") || kind;
    const original = originals[index];
    out.push(restored.has(index) && original != null ? (
      <button type="button" key={`${turn.id}-m${index}`} className={styles.markRestored} title="You kept this. Click to remove it again." onClick={() => toggle(index)}>{original}</button>
    ) : (
      <button
        type="button"
        key={`${turn.id}-m${index}`}
        className={marker.marker.startsWith("[DROPPED") ? styles.markDropped : styles.mark}
        title={original != null ? `${why}. Removed “${original}”. Click to keep it.` : `${why}. This one can't be put back here.`}
        disabled={original == null}
        onClick={() => toggle(index)}
      >{marker.marker}</button>
    ));
    cursor = marker.end;
  });
  out.push(withAdded(turn.text.slice(cursor), chat.edits.added, removeAdded, `${turn.id}-end`));
  return <>{out}</>;
}

/**
 * Each chat before and after redaction, with every marker highlighted and its reason. The seller restores a false
 * positive by clicking it, or removes more by selecting text in the After column (Agent context §7.13).
 */
export default function RedactionReview({ chats, onEdit }: { chats: DraftChat[]; onEdit: (chatHash: string, edits: RedactionEdits) => void }) {
  const [activeHash, setActiveHash] = useState(chats[0]?.chatHash ?? "");
  const [changedOnly, setChangedOnly] = useState(true);
  const [shown, setShown] = useState(PAGE);
  const [selection, setSelection] = useState("");
  const chat = chats.find((c) => c.chatHash === activeHash) ?? chats[0];

  const view = useMemo(() => {
    if (!chat) return null;
    const final = finalTurns(chat);
    const rawById = new Map(chat.parsed.turns.map((turn) => [turn.id, turn]));
    const unreviewed = new Set(chat.redaction.unreviewedTurnIds);
    const reasonsByTurn = new Map<string, Map<string, string[]>>();
    for (const span of chat.redaction.spans) {
      const byKind = reasonsByTurn.get(span.turnId) ?? new Map<string, string[]>();
      const kind = span.kind === "dropped_tool_result" ? "third_party" : span.kind;
      byKind.set(kind, [...new Set([...(byKind.get(kind) ?? []), span.reason])]);
      reasonsByTurn.set(span.turnId, byKind);
    }
    const rows = chat.redaction.turns
      .map((turn, index) => ({ turn, final: final[index]!, raw: rawById.get(turn.id) }))
      .filter((row) => row.turn.text.trim() || row.raw?.text.trim());
    const changed = rows.filter((row) => row.final.text !== row.raw?.text || unreviewed.has(row.turn.id));
    return { rows: changedOnly ? changed : rows, changedCount: changed.length, unreviewed, reasonsByTurn, leaks: scanForLeaks(final) };
  }, [chat, changedOnly]);

  if (!chat || !view) return null;

  function captureSelection() {
    const text = window.getSelection()?.toString().trim() ?? "";
    setSelection(text.length > 1 && text.length <= 200 && !text.includes("\n") ? text : "");
  }

  function redactSelection() {
    if (!selection || chat!.edits.added.includes(selection)) return setSelection("");
    onEdit(chat!.chatHash, { ...chat!.edits, added: [...chat!.edits.added, selection] });
    setSelection("");
    window.getSelection()?.removeAllRanges();
  }

  return (
    <article className={styles.panel} id="sell-redaction">
      <div className={styles.panelHead}>
        <div><p className={styles.kicker}>Step 2</p><h2>Check what gets removed</h2></div>
        <span className={view.leaks.length ? styles.warningTag : styles.safeTag}>{view.leaks.length ? `${view.leaks.length} TO FIX` : "LEAK SCAN CLEAN"}</span>
      </div>
      <p className={styles.panelIntro}>Click a highlighted marker to keep that text, or select text on the right to remove it too. Only the right-hand side ever leaves this browser.</p>

      {chats.length > 1 ? (
        <div className={styles.chatChips} role="tablist" aria-label="Chats">
          {chats.map((c) => (
            <button type="button" role="tab" key={c.chatHash} aria-selected={c.chatHash === chat.chatHash} className={c.chatHash === chat.chatHash ? styles.chatChipActive : styles.chatChip} onClick={() => { setActiveHash(c.chatHash); setShown(PAGE); }}>
              <PartnerLogo name="claude" size={13} decorative /> {c.title}
            </button>
          ))}
        </div>
      ) : null}

      <div className={styles.metrics}>
        <div><strong>{chat.redaction.spans.length + chat.edits.added.length - chat.edits.restored.length}</strong><span>removed</span></div>
        <div className={chat.redaction.unreviewedTurnIds.length ? styles.metricWarn : ""}><strong>{chat.redaction.unreviewedTurnIds.length}</strong><span>turns not AI-checked</span></div>
        <div className={view.leaks.length ? styles.metricBad : ""}><strong>{view.leaks.length}</strong><span>leak scan findings</span></div>
      </div>
      {chat.extracted ? <p className={styles.tinyNote}>This chat&apos;s nodes are already extracted. Changes here still apply to its full chat, if you sell it.</p> : null}
      {chat.redaction.reviewError ? <p className={styles.aiLockNote}>The model couldn&apos;t check some turns. {errorText(new Error(chat.redaction.reviewError))} They keep the rules-only result and are marked below.</p> : null}
      {view.leaks.length ? <p className={styles.aiLockNote}>The leak scanner still finds: {view.leaks.slice(0, 4).join("; ")}. Select it on the right to remove it before extracting.</p> : null}

      <div className={styles.reviewToolbar}>
        <label className={styles.checkLabel}><input type="checkbox" checked={changedOnly} onChange={(event) => setChangedOnly(event.target.checked)} /> Only turns with changes ({view.changedCount})</label>
        {selection ? (
          <span className={styles.selectionBar}>
            Remove “{selection.length > 40 ? `${selection.slice(0, 40)}…` : selection}” everywhere in this chat?
            <button type="button" className={styles.secondaryButton} onClick={redactSelection}>Remove</button>
            <button type="button" className={styles.textButton} onClick={() => setSelection("")}>Cancel</button>
          </span>
        ) : null}
      </div>

      {view.rows.length ? (
        <div className={styles.diffHead}><span>Before · stays here</span><span>After · what&apos;s sent</span></div>
      ) : <p className={styles.tinyNote}>Nothing was removed from this chat.</p>}
      <div className={styles.diffList}>
        {view.rows.slice(0, shown).map(({ turn, raw }) => (
          <div key={turn.id} className={styles.diffRow}>
            <div className={styles.diffMeta}>
              <span>{turn.role === "tool_result" ? `tool · ${turn.toolName ?? "result"}` : turn.role}</span>
              {view.unreviewed.has(turn.id) ? <span className={styles.notChecked}>not AI-checked</span> : null}
            </div>
            <pre className={styles.diffBefore}>{raw?.text ?? ""}</pre>
            <pre className={styles.diffAfter} onMouseUp={captureSelection}>
              <AfterText turn={turn} raw={raw} chat={chat} reasons={view.reasonsByTurn.get(turn.id) ?? new Map()} onChange={(edits) => onEdit(chat.chatHash, edits)} />
            </pre>
          </div>
        ))}
      </div>
      {view.rows.length > shown ? <button type="button" className={styles.textButton} onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, view.rows.length - shown)} more turns</button> : null}
    </article>
  );
}
