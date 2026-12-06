"use client";

import { useRef, useState, type DragEvent } from "react";
import { chatHash, detectSource, parseChatTextWithMeta, type ParsedChat } from "@buymychat/vault/core";
import { PartnerLogo } from "@/components/PartnerLogo";
import { isListingLabel, labelFromTitle, type DraftChat, type ListingDraft } from "@/lib/sell-drafts";
import styles from "./sell.module.css";

export type ReadChat = {
  fileName: string;
  chatHash: string;
  parsed: ParsedChat;
  title: string;
  startedAt: string;
  turnCount: number;
  tokens: number;
  synthetic: boolean;
};
type Refused = { fileName: string; error: string };
export type ImportTarget = { label: string; title: string; isNew: boolean };

const NEW = "__new__";

function hasSyntheticMarker(text: string): boolean {
  return text.split(/\r?\n/, 50).some((line) => {
    try {
      const record = JSON.parse(line) as { synthetic?: unknown; meta?: { synthetic?: unknown } };
      return record.synthetic === true || record.meta?.synthetic === true;
    } catch {
      return false;
    }
  });
}

const isChatFile = (name: string) => /\.jsonl(\.zst)?$/i.test(name);

/** A file's text. Codex compresses its chats as .jsonl.zst; browsers without zstd get a clear refusal. */
async function fileText(file: File): Promise<string> {
  if (!file.name.toLowerCase().endsWith(".zst")) return file.text();
  let unzstd: DecompressionStream;
  try {
    unzstd = new DecompressionStream("zstd" as CompressionFormat);
  } catch {
    throw new Error("This browser can't unpack .zst files. Unpack it with zstd -d and drop the .jsonl instead.");
  }
  return new Response(file.stream().pipeThrough(unzstd)).text();
}

/**
 * Reads one Claude Code or Codex chat in this browser; which agent wrote it comes from the file (BMC-78).
 * The chat id comes from inside the file, never from its name (BMC-49).
 */
async function readChatFile(file: File): Promise<ReadChat | Refused> {
  try {
    const text = await fileText(file);
    const synthetic = file.name.toLowerCase().includes("synthetic") || hasSyntheticMarker(text);
    const source = detectSource(text);
    const result = parseChatTextWithMeta(text, { source, synthetic });
    if (result.turns.length === 0) return { fileName: file.name, error: "No chat turns found. Is this a Claude Code or Codex chat?" };
    const firstUser = result.turns.find((turn) => turn.role === "user" && turn.text.trim())?.text.trim() ?? "";
    const hash = chatHash(source, result.sessionId);
    return {
      fileName: file.name,
      chatHash: hash,
      parsed: {
        meta: { sessionId: result.sessionId, chatHash: hash, source, transcriptPath: file.name, synthetic, ...(result.title ? { title: result.title } : {}) },
        turns: result.turns,
      },
      title: result.title?.trim() || firstUser.slice(0, 90) || "Untitled chat",
      startedAt: result.turns.find((turn) => turn.timestamp)?.timestamp ?? "",
      turnCount: result.turns.length,
      tokens: result.turns.reduce((sum, turn) => sum + (turn.usage ? turn.usage.input + turn.usage.output : 0), 0),
      synthetic,
    };
  } catch (error) {
    return { fileName: file.name, error: error instanceof Error ? error.message : "This file couldn't be read." };
  }
}

export function formatTokens(tokens: number): string {
  return tokens >= 1_000_000 ? `${(tokens / 1_000_000).toFixed(1)}M` : tokens >= 1000 ? `${Math.round(tokens / 1000)}k` : String(tokens);
}

export function formatDay(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export default function ImportStep({
  seller,
  listings,
  chats,
  activeLabel,
  busy,
  onImport,
}: {
  seller: string;
  listings: ListingDraft[];
  chats: DraftChat[];
  activeLabel: string;
  busy: boolean;
  onImport: (picked: ReadChat[], target: ImportTarget) => void;
}) {
  const [read, setRead] = useState<ReadChat[]>([]);
  const [refused, setRefused] = useState<Refused[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [reading, setReading] = useState("");
  const [dragging, setDragging] = useState(false);
  const [target, setTarget] = useState(activeLabel || NEW);
  const [title, setTitle] = useState("");
  const [label, setLabel] = useState("");
  const [labelEdited, setLabelEdited] = useState(false);
  const folderInput = useRef<HTMLInputElement>(null);

  async function addFiles(files: File[]) {
    const jsonl = files.filter((file) => isChatFile(file.name));
    if (!jsonl.length) {
      setRefused([{ fileName: files[0]?.name ?? "Selection", error: "No .jsonl or .jsonl.zst files in this selection." }]);
      return;
    }
    // One file at a time, so a big folder doesn't hold every raw file in memory at once.
    const results: Array<ReadChat | Refused> = [];
    for (const [index, file] of jsonl.entries()) {
      setReading(`Reading ${index + 1} of ${jsonl.length}…`);
      results.push(await readChatFile(file));
    }
    const ok = results.filter((result): result is ReadChat => "parsed" in result);
    setRefused(results.filter((result): result is Refused => "error" in result));
    setRead((current) => {
      const byHash = new Map(current.map((chat) => [chat.chatHash, chat]));
      for (const chat of ok) byHash.set(chat.chatHash, chat);
      return [...byHash.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    });
    setSelected((current) => new Set([...current, ...ok.filter((chat) => !chats.some((c) => c.chatHash === chat.chatHash)).map((chat) => chat.chatHash)]));
    setReading("");
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    void addFiles([...event.dataTransfer.files]);
  }

  function toggle(hash: string) {
    if (chats.some((c) => c.chatHash === hash)) return;
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(hash)) next.delete(hash); else next.add(hash);
      return next;
    });
  }

  const isNew = target === NEW || !listings.some((listing) => listing.label === target);
  const labelTaken = isNew && listings.some((listing) => listing.label === label);
  const labelOk = isListingLabel(label) && !labelTaken;
  const picked = read.filter((chat) => selected.has(chat.chatHash));
  const canImport = picked.length > 0 && !busy && (!isNew || (title.trim() && labelOk));
  const existing = listings.find((listing) => listing.label === target);

  function submit() {
    if (!canImport) return;
    onImport(picked, isNew ? { label, title: title.trim(), isNew: true } : { label: target, title: existing?.title ?? target, isNew: false });
    setRead((current) => current.filter((chat) => !selected.has(chat.chatHash)));
    setSelected(new Set());
    if (isNew) { setTitle(""); setLabel(""); setLabelEdited(false); setTarget(label); }
  }

  return (
    <article className={styles.panel} id="sell-import">
      <div className={styles.panelHead}>
        <div><p className={styles.kicker}>Step 1</p><h2>Import chats</h2></div>
        <span className={styles.safeTag}>READ IN THIS BROWSER</span>
      </div>
      <p className={styles.panelIntro}>Your files stay in this browser. Only redacted text is sent for review.</p>

      <label
        className={dragging ? styles.dropZoneActive : styles.dropZone}
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <input type="file" multiple accept=".jsonl,.zst,application/jsonl,application/x-ndjson" onChange={(event) => { void addFiles([...(event.target.files ?? [])]); event.target.value = ""; }} />
        <span className={styles.uploadMark}><PartnerLogo name="claude" size={22} decorative /></span>
        <span><b>{reading || "Drop chat files here, or choose them"}</b><small>Claude Code or Codex .jsonl files · as many as you like</small></span>
        <span className={styles.fileAction}>Choose files</span>
      </label>
      <div className={styles.importHelp}>
        <p>Claude Code keeps each project&apos;s chats in <code>~/.claude/projects/&lt;project-folder&gt;/</code>, and Codex keeps them by date in <code>~/.codex/sessions/</code>. In the macOS file picker, <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>.</kbd> shows hidden folders.</p>
        <button type="button" className={styles.textButton} onClick={() => folderInput.current?.click()}>Choose a whole folder</button>
        {/* webkitdirectory works in Chrome and Edge; other browsers pick files instead. */}
        <input
          ref={folderInput}
          type="file"
          hidden
          multiple
          {...{ webkitdirectory: "" }}
          onChange={(event) => { void addFiles([...(event.target.files ?? [])]); event.target.value = ""; }}
        />
      </div>

      {refused.length ? (
        <ul className={styles.refusedList} role="alert">
          {refused.map((file) => <li key={file.fileName}><b>{file.fileName}</b> {file.error}</li>)}
        </ul>
      ) : null}

      {read.length ? (
        <>
          <table className={styles.chatTable}>
            <thead><tr><th aria-label="Import" /><th>Chat</th><th>Date</th><th>Turns</th><th>Tokens</th><th>Chat id</th></tr></thead>
            <tbody>
              {read.map((chat) => {
                const already = chats.find((c) => c.chatHash === chat.chatHash);
                return (
                  <tr key={chat.chatHash} className={selected.has(chat.chatHash) ? styles.chatRowOn : undefined} onClick={() => toggle(chat.chatHash)}>
                    <td><input type="checkbox" checked={selected.has(chat.chatHash)} disabled={Boolean(already)} onChange={() => toggle(chat.chatHash)} onClick={(event) => event.stopPropagation()} aria-label={`Import ${chat.title}`} /></td>
                    <td>
                      <span className={styles.chatTitle}><PartnerLogo name="claude" size={14} /> {chat.title}</span>
                      <small className={styles.chatFile}>{chat.fileName}{already ? ` · already imported into ${already.listing}; move its nodes in step 3 instead` : ""}</small>
                      {chat.synthetic ? <span className={styles.synthetic}>SYNTHETIC</span> : null}
                    </td>
                    <td>{formatDay(chat.startedAt)}</td>
                    <td>{chat.turnCount}</td>
                    <td>{formatTokens(chat.tokens)}</td>
                    <td><code>{chat.chatHash.slice(0, 10)}</code></td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className={styles.targetBox}>
            <label className={styles.field}>
              <span>Import into</span>
              <select value={isNew ? NEW : target} onChange={(event) => setTarget(event.target.value)}>
                <option value={NEW}>A new listing</option>
                {listings.map((listing) => <option key={listing.label} value={listing.label}>{listing.title} · {listing.label}</option>)}
              </select>
            </label>
            {isNew ? (
              <div className={styles.newListingFields}>
                <label className={styles.field}>
                  <span>Title <small>what it covers; you can change it later</small></span>
                  <input value={title} maxLength={120} placeholder="x402 payments on Hedera" onChange={(event) => {
                    setTitle(event.target.value);
                    if (!labelEdited) setLabel(labelFromTitle(event.target.value));
                  }} />
                </label>
                <label className={styles.field}>
                  <span>Label <small>its permanent ENS name and id</small></span>
                  <input value={label} maxLength={63} placeholder="x402-payments" aria-invalid={Boolean(label) && !labelOk} onChange={(event) => { setLabel(event.target.value.toLowerCase()); setLabelEdited(true); }} />
                </label>
                <p className={label && !labelOk ? styles.fieldError : styles.fieldHint}>
                  {labelTaken ? "You already have a draft with this label." : label && !isListingLabel(label) ? "Use lowercase letters, digits and inner hyphens." : <>Its name will be <code>{label || "label"}.{seller}</code>. A listing can cover one feature, one fix or a whole small project.</>}
                </p>
              </div>
            ) : null}
          </div>

          <div className={styles.actionRow}>
            <button type="button" className={styles.primaryButton} onClick={submit} disabled={!canImport}>
              Import {picked.length} {picked.length === 1 ? "chat" : "chats"} <span>→</span>
            </button>
            <span className={styles.signedNote}>Redaction rules run here first. Then the redacted text is checked by our model, signed by this browser.</span>
          </div>
        </>
      ) : null}
    </article>
  );
}
