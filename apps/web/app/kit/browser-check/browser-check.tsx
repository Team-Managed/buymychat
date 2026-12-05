"use client";

import { useEffect, useMemo, useState } from "react";
import { privateKeyToAccount } from "viem/accounts";
import {
  createBrowserModelCaller,
  extractSession,
  hashSessionId,
  parseTranscriptWithMeta,
  redactCore,
  redactSession,
  scanForLeaks,
  type ParsedSession,
  type RedactedSession,
  type SessionExtractionResult,
  type Turn,
} from "@buymychat/vault/core";
import {
  loadOrCreateBrowserDevice,
  readBrowserDevice,
  type BrowserDevice,
} from "@buymychat/wallet/browser";
import styles from "./browser-check.module.css";

type Source = "claude-code" | "local-agent";
type DraftRecord = SessionExtractionResult & {
  id: string;
  createdAt: string;
  synthetic: boolean;
  sourceName: string;
};
type Notice = { kind: "info" | "success" | "error"; text: string };

const DATABASE = "buymychat-browser-workbench";
const STORE = "drafts";

function openDraftDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open the local draft store"));
  });
}

async function saveDraft(draft: DraftRecord): Promise<void> {
  const db = await openDraftDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(draft);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Could not save the draft locally"));
      tx.onabort = () => reject(tx.error ?? new Error("Draft save was cancelled"));
    });
  } finally {
    db.close();
  }
}

async function listDrafts(): Promise<DraftRecord[]> {
  const db = await openDraftDb();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
      request.onsuccess = () => {
        const records = request.result as DraftRecord[];
        resolve(records.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      };
      request.onerror = () => reject(request.error ?? new Error("Could not read local drafts"));
    });
  } finally {
    db.close();
  }
}

function hasSyntheticMarker(text: string): boolean {
  return text.split(/\r?\n/).some((line) => {
    try {
      const record = JSON.parse(line) as { synthetic?: unknown; meta?: { synthetic?: unknown } };
      return record.synthetic === true || record.meta?.synthetic === true;
    } catch {
      return false;
    }
  });
}

function exactRule(value: string) {
  const escaped = value.trim().replace(/[.*+?^$()|[\]\\]/g, "\\$&");
  return escaped ? { pattern: escaped, reason: "Creator-added browser rule" } : null;
}

function previewTurns(turns: Turn[]): string {
  return turns
    .map((turn) => {
      const tool = turn.toolName
        ? "tool: " + turn.toolName + " " + (turn.toolInput === undefined ? "" : JSON.stringify(turn.toolInput))
        : "";
      const content = [turn.text, tool].filter(Boolean).join("\n");
      return "[" + turn.role + "] " + content;
    })
    .join("\n\n");
}

export default function BrowserCheck() {
  const [raw, setRaw] = useState("");
  const [sourceName, setSourceName] = useState("Pasted transcript");
  const [source, setSource] = useState<Source>("claude-code");
  const [synthetic, setSynthetic] = useState(false);
  const [manualTerms, setManualTerms] = useState("");
  const [keepTerms, setKeepTerms] = useState("");
  const [owner, setOwner] = useState("");
  const [device, setDevice] = useState<BrowserDevice | null>(null);
  const [parsed, setParsed] = useState<ParsedSession | null>(null);
  const [redacted, setRedacted] = useState<RedactedSession | null>(null);
  const [redactionCount, setRedactionCount] = useState(0);
  const [leakCount, setLeakCount] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<DraftRecord[]>([]);
  const [activeDraft, setActiveDraft] = useState<DraftRecord | null>(null);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<Notice>({
    kind: "info",
    text: "Choose a local transcript or try the labeled synthetic sample.",
  });

  const manualRedactions = useMemo(
    () => manualTerms.split("\n").map(exactRule).filter((rule): rule is { pattern: string; reason: string } => rule !== null),
    [manualTerms],
  );
  const termsToKeep = useMemo(
    () => keepTerms.split("\n").map((term) => term.trim()).filter(Boolean),
    [keepTerms],
  );

  useEffect(() => {
    let mounted = true;
    void Promise.all([
      readBrowserDevice().catch(() => null),
      listDrafts().catch(() => []),
    ]).then(([savedDevice, savedDrafts]) => {
      if (!mounted) return;
      setDevice(savedDevice);
      setDrafts(savedDrafts);
    });
    return () => { mounted = false; };
  }, []);

  function clearPipeline() {
    setParsed(null);
    setRedacted(null);
    setRedactionCount(0);
    setLeakCount(null);
    setActiveDraft(null);
  }

  async function chooseFile(file?: File) {
    if (!file) return;
    try {
      const text = await file.text();
      setRaw(text);
      setSourceName(file.name);
      setSource(file.name.toLowerCase().includes("claude") ? "claude-code" : source);
      setSynthetic(file.name.toLowerCase().includes("synthetic") || hasSyntheticMarker(text));
      clearPipeline();
      setNotice({ kind: "success", text: file.name + " read in this browser. The original file has not been uploaded." });
    } catch {
      setNotice({ kind: "error", text: "This browser could not read the selected file." });
    }
  }

  function parseLocally() {
    if (!raw.trim()) {
      setNotice({ kind: "error", text: "Choose a JSONL file or paste transcript text first." });
      return;
    }
    try {
      const markedSynthetic = synthetic || sourceName.toLowerCase().includes("synthetic") || hasSyntheticMarker(raw);
      if (markedSynthetic) setSynthetic(true);
      const sessionId = sourceName.replace(/\.jsonl$/i, "").slice(0, 120) || crypto.randomUUID();
      const result = parseTranscriptWithMeta(raw, {
        source,
        sessionId,
        synthetic: markedSynthetic,
      });
      if (result.turns.length === 0) {
        throw new Error("No transcript turns were recognized. Check the selected source format.");
      }
      const next: ParsedSession = {
        meta: {
          sessionId,
          sessionHash: hashSessionId(sessionId),
          source,
          transcriptPath: sourceName,
          synthetic: markedSynthetic,
          ...(result.title ? { title: result.title } : {}),
        },
        turns: result.turns,
      };
      setParsed(next);
      setRedacted(null);
      setRedactionCount(0);
      setLeakCount(null);
      setActiveDraft(null);
      setNotice({ kind: "success", text: "Parsed " + result.turns.length + " turns locally. No network request was made." });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Transcript parsing failed." });
    }
  }

  function redactLocally() {
    if (!parsed) {
      setNotice({ kind: "error", text: "Parse the transcript before running redaction." });
      return;
    }
    try {
      const result = redactCore(parsed.turns, { manualRedactions });
      const next: RedactedSession = {
        meta: {
          sessionHash: parsed.meta.sessionHash,
          source: parsed.meta.source,
          synthetic: parsed.meta.synthetic,
        },
        turns: result.turns,
      };
      const leaks = scanForLeaks(result.turns);
      setRedacted(next);
      setRedactionCount(result.spans.length);
      setLeakCount(leaks.length);
      setActiveDraft(null);
      setNotice({
        kind: leaks.length ? "error" : "success",
        text: leaks.length
          ? "Local rules ran, but the leak scanner still found " + leaks.length + " possible issue(s). Review before sending anything."
          : "Local rules redacted " + result.spans.length + " item(s). The raw transcript is still only in this browser.",
      });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Local redaction failed." });
    }
  }

  async function ensureDevice(): Promise<BrowserDevice> {
    const saved = await loadOrCreateBrowserDevice();
    setDevice(saved);
    return saved;
  }

  function modelCaller(activeDevice: BrowserDevice) {
    if (!owner.trim()) throw new Error("Enter the creator ENS name whose device is approved for model calls.");
    return createBrowserModelCaller({
      apiUrl: "",
      owner: owner.trim(),
      account: privateKeyToAccount(activeDevice.privateKey),
    });
  }

  async function reviewWithModel() {
    if (!parsed) {
      setNotice({ kind: "error", text: "Parse a transcript before asking for the signed privacy review." });
      return;
    }
    setBusy("review");
    try {
      const activeDevice = await ensureDevice();
      const reviewed = await redactSession(parsed, {
        manualRedactions,
        keepTerms: termsToKeep,
        modelCall: modelCaller(activeDevice),
      });
      const leaks = scanForLeaks(reviewed.turns);
      const next: RedactedSession = { meta: reviewed.meta, turns: reviewed.turns };
      setRedacted(next);
      setRedactionCount(reviewed.spans.length);
      setLeakCount(leaks.length);
      setActiveDraft(null);
      setNotice({
        kind: leaks.length ? "error" : "success",
        text: leaks.length
          ? "Signed review finished, but " + leaks.length + " possible leak(s) remain. Review before extraction."
          : "Signed model review finished. " + reviewed.spans.length + " redaction(s) are ready for extraction.",
      });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Signed privacy review failed." });
    } finally {
      setBusy("");
    }
  }

  async function extractAndSave() {
    if (!redacted) {
      setNotice({ kind: "error", text: "Run local redaction or the signed privacy review first." });
      return;
    }
    const remainingLeaks = scanForLeaks(redacted.turns);
    setLeakCount(remainingLeaks.length);
    if (remainingLeaks.length) {
      setNotice({ kind: "error", text: "Extraction stopped. The leak scanner found " + remainingLeaks.length + " possible issue(s)." });
      return;
    }
    setBusy("extract");
    try {
      const activeDevice = await ensureDevice();
      const result = await extractSession(redacted, { modelCall: modelCaller(activeDevice) });
      const draft: DraftRecord = {
        ...result,
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        synthetic: redacted.meta.synthetic,
        sourceName,
      };
      await saveDraft(draft);
      setDrafts(await listDrafts());
      setActiveDraft(draft);
      setNotice({
        kind: "success",
        text: "Saved " + result.nodes.length + " proposed node(s) and " + result.edges.length + " edge(s) to IndexedDB. Nothing was published.",
      });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Signed extraction failed." });
    } finally {
      setBusy("");
    }
  }

  async function createOrLoadDevice() {
    setBusy("device");
    try {
      const saved = await loadOrCreateBrowserDevice();
      setDevice(saved);
      setNotice({
        kind: "success",
        text: "Browser device ready. Its private key is stored as raw bytes in IndexedDB and never sent to the server.",
      });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Could not create a browser device." });
    } finally {
      setBusy("");
    }
  }

  function exportRedacted() {
    if (!redacted) return;
    const text = redacted.turns.map((turn) => JSON.stringify(turn)).join("\n");
    const url = URL.createObjectURL(new Blob([text], { type: "application/x-ndjson" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = redacted.meta.sessionHash + "-redacted.jsonl";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const preview = redacted ? previewTurns(redacted.turns) : "";

  return (
    <main className={styles.page}>
      <header className={styles.nav}>
        <a className={styles.brand} href="/" aria-label="BuyMyChat home">
          <img src="/brand/app-icon.svg" alt="" />
          <span>buymychat<span className={styles.brandDot}>.</span></span>
        </a>
        <nav aria-label="Studio navigation">
          <a href="/market">Cloud store <span aria-hidden="true">↗</span></a>
          <a href="/studio/graph">Studio Graph <span aria-hidden="true">↗</span></a>
        </nav>
      </header>

      <section className={styles.hero}>
        <div className={styles.heroCopy}>
          <p className={styles.eyebrow}><span className={styles.liveDot} /> STUDIO / BROWSER WORKBENCH</p>
          <h1>See the pipeline<br /><em>run on this device.</em></h1>
          <p className={styles.lede}>Parse a session, inspect its redactions, then sign a model call and keep the proposed graph in this browser.</p>
          <div className={styles.pills}>
            <span><i /> Raw transcript stays local</span>
            <span><i /> Shared vault core</span>
            {synthetic ? <span className={styles.synthetic}>SYNTHETIC SAMPLE</span> : null}
          </div>
        </div>
        <div className={styles.heroArt} aria-hidden="true">
          <div className={styles.orbit} />
          <div className={styles.orbitTwo} />
          <div className={styles.orbitThree} />
          <div className={styles.coreMark}>B<span>↗</span></div>
          <div className={styles.artCaption}><b>LOCAL FIRST</b><br />RULES → REVIEW → GRAPH</div>
        </div>
      </section>

      <section className={styles.steps} aria-label="Browser pipeline steps">
        <div className={parsed ? styles.stepDone : styles.step}><span>01</span><b>Parse</b><small>in memory</small></div>
        <div className={redacted ? styles.stepDone : styles.step}><span>02</span><b>Redact</b><small>on device</small></div>
        <div className={activeDraft ? styles.stepDone : styles.step}><span>03</span><b>Extract</b><small>signed request</small></div>
        <div className={activeDraft ? styles.stepDone : styles.step}><span>04</span><b>Keep</b><small>IndexedDB draft</small></div>
      </section>

      <div className={styles.content}>
        <section className={styles.mainColumn} aria-label="Transcript pipeline">
          <article className={styles.panel}>
            <div className={styles.panelHead}>
              <div><p className={styles.kicker}>01 / INPUT</p><h2>Bring a session in</h2></div>
              {synthetic ? <span className={styles.synthetic}>SYNTHETIC</span> : null}
            </div>
            <p className={styles.panelIntro}>Pick a JSONL file from your device, or paste transcript text. Reading and parsing happen in this tab.</p>
            <label className={styles.dropZone}>
              <input type="file" accept=".jsonl,application/jsonl,application/x-ndjson" onChange={(event) => void chooseFile(event.target.files?.[0])} />
              <span className={styles.uploadMark}>＋</span>
              <span><b>Choose a transcript</b><small>JSONL · read locally in this browser</small></span>
              <span className={styles.fileAction}>Browse files</span>
            </label>
            
            <div className={styles.orRow}><span /> OR PASTE JSONL <span /></div>
            <label className={styles.fieldLabel} htmlFor="transcript">Transcript text</label>
            <textarea
              id="transcript"
              className={styles.codeInput}
              value={raw}
              spellCheck={false}
              placeholder="Paste Claude Code or BuyMyChat local-agent JSONL here…"
              onChange={(event) => {
                setRaw(event.target.value);
                setSourceName("Pasted transcript");
                clearPipeline();
              }}
            />
            <div className={styles.formGrid}>
              <label className={styles.field}>
                <span>Transcript format</span>
                <select value={source} onChange={(event) => { setSource(event.target.value as Source); clearPipeline(); }}>
                  <option value="claude-code">Claude Code</option>
                  <option value="local-agent">BuyMyChat local-agent</option>
                </select>
              </label>
              <label className={styles.checkField}>
                <input type="checkbox" checked={synthetic} onChange={(event) => { setSynthetic(event.target.checked); clearPipeline(); }} />
                <span><b>Mark as synthetic</b><small>Required for dummy data</small></span>
              </label>
            </div>
            <div className={styles.actionRow}>
              <button type="button" className={styles.primaryButton} onClick={parseLocally} disabled={!raw.trim()}>Parse in browser <span>→</span></button>
            </div>
            {parsed ? (
              <div className={styles.resultStrip}>
                <span className={styles.statusDot} />
                <span><b>{parsed.turns.length} turns parsed</b><small>session {parsed.meta.sessionHash} · {parsed.meta.source}</small></span>
                {parsed.meta.synthetic ? <span className={styles.synthetic}>SYNTHETIC</span> : null}
              </div>
            ) : null}
          </article>

          <article className={styles.panel}>
            <div className={styles.panelHead}>
              <div><p className={styles.kicker}>02 / REDACTION</p><h2>Review what stays</h2></div>
              {redacted ? <span className={leakCount ? styles.warningTag : styles.safeTag}>{leakCount ? "CHECK REQUIRED" : "RULES APPLIED"}</span> : null}
            </div>
            <p className={styles.panelIntro}>Rules run on the parsed turns in memory. Add project-specific strings that should be removed before a model request.</p>
            <label className={styles.fieldLabel} htmlFor="manual-terms">Extra strings to redact <span>one per line</span></label>
            <textarea id="manual-terms" className={styles.smallInput} value={manualTerms} onChange={(event) => setManualTerms(event.target.value)} placeholder={"Private branch name\nInternal customer label"} />
            <label className={styles.fieldLabel} htmlFor="keep-terms">Public terms to preserve during AI review <span>one per line</span></label>
            <textarea id="keep-terms" className={styles.smallInput} value={keepTerms} onChange={(event) => setKeepTerms(event.target.value)} placeholder={"Public product name\nTeam handle"} />
            <div className={styles.actionRow}>
              <button type="button" className={styles.secondaryButton} onClick={redactLocally} disabled={!parsed}>Run local rules</button>
              <button type="button" className={styles.secondaryButton} onClick={() => void reviewWithModel()} disabled={!parsed || Boolean(busy)}>
                {busy === "review" ? "Reviewing…" : "Signed AI privacy review"}
              </button>
              {redacted ? <button type="button" className={styles.textButton} onClick={exportRedacted}>Download redacted JSONL</button> : null}
            </div>
            {redacted ? (
              <>
                <div className={styles.metrics}>
                  <div><strong>{redacted.turns.length}</strong><span>turns kept</span></div>
                  <div><strong>{redactionCount}</strong><span>redactions</span></div>
                  <div className={leakCount ? styles.metricBad : ""}><strong>{leakCount ?? "—"}</strong><span>leak scan findings</span></div>
                </div>
                <pre className={styles.preview}>{preview || "No visible text turns."}</pre>
                {redacted.meta.synthetic ? <span className={styles.synthetic}>SYNTHETIC DATA</span> : null}
              </>
            ) : (
              <div className={styles.emptyHint}><span>✳</span><p>Run parsing first. Original text remains in this tab while the redacted preview is prepared.</p></div>
            )}
          </article>

          <article className={styles.panel}>
            <div className={styles.panelHead}>
              <div><p className={styles.kicker}>03 / SIGNED MODEL CALL</p><h2>Extract a draft graph</h2></div>
              <span className={styles.routeTag}>POST /api/model/extract</span>
            </div>
            <p className={styles.panelIntro}>Only redacted turns are sent. The browser device signs the request locally; proposed graph objects are written to IndexedDB, not published.</p>
            <div className={styles.actionRow}>
              <button type="button" className={styles.primaryButton} onClick={() => void extractAndSave()} disabled={!redacted || Boolean(busy) || leakCount !== 0}>
                {busy === "extract" ? "Extracting…" : "Sign & extract redacted turns"}
                <span>→</span>
              </button>
              <span className={styles.signedNote}>No publish or payment in this step</span>
            </div>
            {activeDraft ? (
              <div className={styles.graphResult}>
                <div className={styles.resultHeader}>
                  <div><b>{activeDraft.nodes.length} proposed nodes</b><small>{activeDraft.edges.length} edges · {activeDraft.provenance.length} provenance links</small></div>
                  {activeDraft.synthetic ? <span className={styles.synthetic}>SYNTHETIC</span> : null}
                </div>
                {activeDraft.nodes.length ? (
                  <div className={styles.nodeList}>
                    {activeDraft.nodes.map((node) => (
                      <div className={styles.node} key={node.id}>
                        <div className={styles.nodeMeta}><span className={styles.nodeType}>{node.type.replace("_", " ")}</span><span>PROPOSED</span>{node.synthetic ? <span className={styles.synthetic}>SYNTHETIC</span> : null}</div>
                        <b>{node.title}</b>
                        <p>{node.body || "No summary text."}</p>
                        <code>{node.id}</code>
                      </div>
                    ))}
                  </div>
                ) : <p className={styles.emptyHint}>The model returned no additional graph nodes for this session.</p>}
                <details className={styles.jsonDetails}>
                  <summary>Inspect extraction objects</summary>
                  <pre>{JSON.stringify({ sessionNode: activeDraft.sessionNode, nodes: activeDraft.nodes, edges: activeDraft.edges, provenance: activeDraft.provenance, usage: activeDraft.usage }, null, 2)}</pre>
                </details>
              </div>
            ) : null}
          </article>
        </section>

        <aside className={styles.sideColumn}>
          <article className={styles.sidePanel}>
            <p className={styles.kicker}>DEVICE / LOCAL KEY</p>
            <h2>Browser signer</h2>
            <p className={styles.sideIntro}>Create or load the device key stored in this browser’s IndexedDB.</p>
            {device ? (
              <div className={styles.deviceReady}>
                <span className={styles.statusDot} />
                <div><b>Key ready</b><code>{device.address.slice(0, 8)}…{device.address.slice(-6)}</code></div>
                <span className={styles.idbTag}>INDEXEDDB</span>
              </div>
            ) : <div className={styles.deviceEmpty}><span>◈</span><b>No browser key loaded</b><small>Private key stays on this device.</small></div>}
            <button type="button" className={styles.secondaryButtonWide} onClick={() => void createOrLoadDevice()} disabled={Boolean(busy)}>
              {busy === "device" ? "Opening IndexedDB…" : device ? "Reload browser device" : "Create browser device"}
            </button>
            <label className={styles.field}>
              <span>Creator ENS name</span>
              <input value={owner} onChange={(event) => setOwner(event.target.value)} placeholder="you.buymychat.eth" autoComplete="off" />
            </label>
            <p className={styles.tinyNote}>The device must be approved for this creator before hosted model calls succeed. A new local key alone does not grant access.</p>
          </article>

          <article className={styles.sidePanel}>
            <p className={styles.kicker}>DATA BOUNDARY</p>
            <h2>What leaves this tab</h2>
            <ul className={styles.boundaryList}>
              <li><span className={styles.localMark}>✓</span><div><b>Parse + local rules</b><small>Browser memory only</small></div></li>
              <li><span className={styles.localMark}>✓</span><div><b>Signed model call</b><small>Redacted turns only</small></div></li>
              <li><span className={styles.localMark}>✓</span><div><b>Draft graph</b><small>IndexedDB on this device</small></div></li>
              <li><span className={styles.waitMark}>·</span><div><b>Publish + payment</b><small>Not triggered by this workbench</small></div></li>
            </ul>
            <div className={styles.paymentNote}>A payment test needs an approved device with a funded Hedera testnet pocket and a paid x402 request.</div>
          </article>

          <article className={styles.sidePanel}>
            <div className={styles.draftHeader}><div><p className={styles.kicker}>LOCAL STORE</p><h2>Saved drafts</h2></div><span className={styles.draftCount}>{drafts.length}</span></div>
            {drafts.length ? (
              <div className={styles.savedList}>
                {drafts.map((draft) => (
                  <button type="button" className={activeDraft?.id === draft.id ? styles.savedActive : styles.savedDraft} key={draft.id} onClick={() => setActiveDraft(draft)}>
                    <span className={styles.savedTop}><b>{draft.sourceName}</b>{draft.synthetic ? <span className={styles.synthetic}>SYNTHETIC</span> : null}</span>
                    <small>{new Date(draft.createdAt).toLocaleString()} · {draft.nodes.length} nodes</small>
                    <code>{String(draft.sessionNode.data?.sessionHash ?? "")}</code>
                  </button>
                ))}
              </div>
            ) : <p className={styles.emptySaved}>Extracted graph objects will appear here, stored locally.</p>}
          </article>
        </aside>
      </div>

      <div className={styles.notice + " " + styles[notice.kind]} role={notice.kind === "error" ? "alert" : "status"}>
        <span className={styles.noticeGlyph}>{notice.kind === "success" ? "✓" : notice.kind === "error" ? "!" : "i"}</span>
        <p>{notice.text}</p>
      </div>

      <footer className={styles.footer}>
        <a className={styles.brand} href="/"><img src="/brand/app-icon.svg" alt="" /><span>buymychat<span className={styles.brandDot}>.</span></span></a>
        <span>Browser pipeline workbench <i>·</i> raw sessions stay on this device</span>
        <a href="/">Back to home ↗</a>
      </footer>
    </main>
  );
}