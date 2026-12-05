"use client";

import { useEffect, useMemo, useState } from "react";
import { isAddressEqual } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { normalize } from "viem/ens";
import {
  createBrowserModelCaller,
  chatHash,
  extractChat,
  parseChatTextWithMeta,
  redactCore,
  redactChat,
  scanForLeaks,
  signPublish,
  type EdgeType,
  type NodeStatus,
  type NodeType,
  type ChatExtractionResult,
  type ParsedChat,
  type RedactedChat,
  type Turn,
} from "@buymychat/vault/core";
import {
  loadOrCreateBrowserDevice,
  readBrowserDevice,
  type BrowserDevice,
} from "@buymychat/wallet/browser";
import { currentMetaMaskAccount } from "@/lib/browser-wallet";
import { publicApiBase, publicApiUrl } from "@/lib/public-api";
import { writeListingEnsRecords, type ListingRecordInput } from "@/lib/sell-ens";
import styles from "./sell.module.css";

type Source = "claude-code" | "local-agent";
type ReviewNode = {
  id: string;
  type: NodeType;
  title: string;
  body: string;
  status: NodeStatus;
  synthetic: boolean;
  data: Record<string, unknown>;
  createdAt: string;
};
type PublishSettings = {
  label: string;
  project: string;
  askPrice: string;
  packPrice: string;
  tags: string;
};
type DraftRecord = Omit<ChatExtractionResult, "chatNode" | "nodes"> & {
  id: string;
  createdAt: string;
  synthetic: boolean;
  sourceName: string;
  featureNode: ReviewNode;
  chatNode: ReviewNode;
  nodes: ReviewNode[];
  publishSettings?: PublishSettings;
};
type Notice = { kind: "info" | "success" | "error"; text: string };
type PublishBody = {
  seller: string;
  label: string;
  project: string;
  listing: string;
  synthetic: boolean;
  nodes: Array<Omit<ReviewNode, "status" | "synthetic">>;
  edges: Array<{ src: string; dst: string; type: EdgeType }>;
  provenance: Array<{ nodeId: string; chatHash: string; messageId: string; quote: string | null }>;
};
type PublishedListing = { listing: string; title: string; label: string; contentHash: string; ensTransactions: string[]; recordsReady: boolean };

const DATABASE = "buymychat-browser-workbench";
const STORE = "drafts";

function normalizedEnsName(name: string) {
  try { return name.trim() ? normalize(name.trim()) : ""; }
  catch { return ""; }
}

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
        const records = (request.result as Array<Record<string, unknown>>).map(upgradeDraft);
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
  return escaped ? { pattern: escaped, reason: "Seller-added browser rule" } : null;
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

function slugifyEnsLabel(value: string): string {
  return value.toLowerCase().trim().replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 63);
}

function reviewNode(node: Partial<ReviewNode>, status: NodeStatus = "proposed"): ReviewNode {
  const knownStatus: NodeStatus = node.status === "approved" || node.status === "rejected" ? node.status : status;
  const knownTypes: NodeType[] = ["listing", "chat", "decision", "dead_end", "fix", "problem", "file", "library", "commit"];
  return {
    id: typeof node.id === "string" ? node.id : crypto.randomUUID(),
    type: node.type && knownTypes.includes(node.type) ? node.type : "decision",
    title: typeof node.title === "string" ? node.title : "",
    body: typeof node.body === "string" ? node.body : "",
    status: knownStatus,
    synthetic: node.synthetic === true,
    data: node.data && typeof node.data === "object" && !Array.isArray(node.data) ? node.data : {},
    createdAt: typeof node.createdAt === "string" && !Number.isNaN(Date.parse(node.createdAt)) ? node.createdAt : new Date().toISOString(),
  };
}

function upgradeDraft(record: Record<string, unknown>): DraftRecord {
  // Drafts saved before BMC-49 call the chat node sessionNode, of type session, and its quotes' id sessionHash.
  const raw = record as unknown as Partial<DraftRecord> & { sessionNode?: Partial<ReviewNode>; nodes?: Array<Partial<ReviewNode>> };
  const id = typeof raw.id === "string" ? raw.id : crypto.randomUUID();
  const chatNode = reviewNode({ ...(raw.chatNode ?? raw.sessionNode ?? { id: `chat:${id}`, title: raw.sourceName ?? "Chat", body: "" }), type: "chat" });
  const nodes = Array.isArray(raw.nodes) ? raw.nodes.map((node) => reviewNode(node)) : [];
  // Drafts saved before BMC-79 give the top node the type feature.
  const featureNode = raw.featureNode
    ? reviewNode({ ...raw.featureNode, type: "listing" })
    : reviewNode({ id, type: "listing", title: "Untitled listing", body: "", synthetic: raw.synthetic === true, data: {} });
  return {
    ...(raw as DraftRecord),
    id,
    featureNode,
    chatNode,
    nodes,
    edges: Array.isArray(raw.edges) ? raw.edges : [],
    provenance: Array.isArray(raw.provenance)
      ? raw.provenance.map((row) => ({ ...row, chatHash: row.chatHash ?? (row as { sessionHash?: string }).sessionHash ?? "" }))
      : [],
    usage: raw.usage ?? { inputTokens: 0, outputTokens: 0, chunks: 0 },
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString(),
    synthetic: raw.synthetic === true,
    sourceName: typeof raw.sourceName === "string" ? raw.sourceName : "Chat",
  };
}

function validPrice(value: string): boolean {
  return /^\d+(?:\.\d{1,4})?$/.test(value) && Number(value) > 0;
}

function approvedPublishBody(draft: DraftRecord, seller: string, project: string, label: string, listing: string): PublishBody {
  // The listing's label is its id (BMC-79), so the top node goes out under the label, whatever id the draft gave it.
  const id = (nodeId: string) => (nodeId === draft.featureNode.id ? label : nodeId);
  const nodes = [draft.featureNode, draft.chatNode, ...draft.nodes]
    .filter((node) => node.status === "approved")
    .map(({ status: _status, synthetic: _synthetic, ...node }) => ({ ...node, id: id(node.id) }));
  const publishedIds = new Set(nodes.map((node) => node.id));
  return {
    seller,
    label,
    project,
    listing,
    synthetic: draft.synthetic,
    nodes,
    edges: draft.edges
      .map((edge) => ({ ...edge, src: id(edge.src), dst: id(edge.dst) }))
      .filter((edge) => publishedIds.has(edge.src) && publishedIds.has(edge.dst)),
    provenance: draft.provenance
      .map((row) => ({ ...row, nodeId: id(row.nodeId) }))
      .filter((row) => publishedIds.has(row.nodeId)),
  };
}

export default function SellWorkbench({ embedded = false, onBack }: { embedded?: boolean; onBack?: () => void } = {}) {
  const Root = embedded ? "div" : "main";
  const [raw, setRaw] = useState("");
  const [inputMode, setInputMode] = useState<"file" | "paste">("file");
  const [sourceName, setSourceName] = useState("Pasted chat");
  const [source, setSource] = useState<Source>("claude-code");
  const [featureTitle, setFeatureTitle] = useState("");
  const [manualTerms, setManualTerms] = useState("");
  const [keepTerms, setKeepTerms] = useState("");
  const [owner, setOwner] = useState("");
  const [device, setDevice] = useState<BrowserDevice | null>(null);
  const [listingLabel, setListingLabel] = useState("");
  const [projectName, setProjectName] = useState("");
  const [askPrice, setAskPrice] = useState("0.05");
  const [packPrice, setPackPrice] = useState("1.00");
  const [listingTags, setListingTags] = useState("");
  const [publishedListing, setPublishedListing] = useState<PublishedListing | null>(null);
  const [pendingEnsInput, setPendingEnsInput] = useState<ListingRecordInput | null>(null);
  const [parsed, setParsed] = useState<ParsedChat | null>(null);
  const [redacted, setRedacted] = useState<RedactedChat | null>(null);
  const [redactionCount, setRedactionCount] = useState(0);
  const [leakCount, setLeakCount] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<DraftRecord[]>([]);
  const [activeDraft, setActiveDraft] = useState<DraftRecord | null>(null);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<Notice>({
    kind: "info",
    text: "Choose a chat file or paste its text to begin.",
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
      setOwner(savedDevice?.name ?? "");
      setProjectName(savedDevice?.name ?? "");
      setDrafts(savedDrafts);
    });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (activeDraft) {
      document.getElementById("sell-draft-preview")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [activeDraft]);

  useEffect(() => {
    if (parsed) {
      document.getElementById("sell-redaction-step")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [parsed]);

  useEffect(() => {
    if (redacted) {
      document.getElementById("sell-draft-preview")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [redacted]);

  function clearPipeline() {
    setParsed(null);
    setRedacted(null);
    setRedactionCount(0);
    setLeakCount(null);
    setActiveDraft(null);
    setPublishedListing(null);
    setPendingEnsInput(null);
  }

  function startNewSession() {
    setRaw("");
    setInputMode("file");
    setSourceName("Pasted chat");
    setFeatureTitle("");
    setListingLabel("");
    const fileInput = document.querySelector<HTMLInputElement>("#sell-transcript-input input[type=\"file\"]");
    if (fileInput) fileInput.value = "";
    clearPipeline();
    setNotice({ kind: "info", text: "Choose a chat file or paste its text to begin." });
    document.getElementById("sell-transcript-input")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function selectInputMode(mode: "file" | "paste") {
    if (mode === inputMode) return;
    setInputMode(mode);
    setRaw("");
    setSourceName(mode === "paste" ? "Pasted chat" : "Chat file");
    const fileInput = document.querySelector<HTMLInputElement>('#sell-transcript-input input[type="file"]');
    if (fileInput) fileInput.value = "";
    clearPipeline();
  }

  function persistDraft(next: DraftRecord) {
    setActiveDraft(next);
    setDrafts((current) => [next, ...current.filter((draft) => draft.id !== next.id)].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    void saveDraft(next).catch((error) => setNotice({ kind: "error", text: error instanceof Error ? error.message : "Could not save the draft changes." }));
  }

  function updateReviewNode(nodeId: string, patch: Partial<Pick<ReviewNode, "title" | "body" | "status">>) {
    if (!activeDraft) return;
    const next: DraftRecord = {
      ...activeDraft,
      featureNode: activeDraft.featureNode.id === nodeId ? { ...activeDraft.featureNode, ...patch } : activeDraft.featureNode,
      chatNode: activeDraft.chatNode.id === nodeId ? { ...activeDraft.chatNode, ...patch } : activeDraft.chatNode,
      nodes: activeDraft.nodes.map((node) => node.id === nodeId ? { ...node, ...patch } : node),
    };
    persistDraft(next);
  }

  function updatePublishSettings(patch: Partial<PublishSettings>) {
    const current: PublishSettings = activeDraft?.publishSettings ?? {
      label: listingLabel,
      project: projectName,
      askPrice,
      packPrice,
      tags: listingTags,
    };
    const next = { ...current, ...patch };
    setListingLabel(next.label);
    setProjectName(next.project);
    setAskPrice(next.askPrice);
    setPackPrice(next.packPrice);
    setListingTags(next.tags);
    if (activeDraft) persistDraft({ ...activeDraft, publishSettings: next });
  }

  function openDraft(draft: DraftRecord) {
    const saved = upgradeDraft(draft as unknown as Record<string, unknown>);
    setActiveDraft(saved);
    setFeatureTitle(saved.featureNode.title);
    const settings = saved.publishSettings;
    setListingLabel(settings?.label ?? slugifyEnsLabel(saved.featureNode.title));
    setProjectName(settings?.project ?? "");
    setAskPrice(settings?.askPrice ?? "0.05");
    setPackPrice(settings?.packPrice ?? "1.00");
    setListingTags(settings?.tags ?? "");
    setPublishedListing(null);
    setPendingEnsInput(null);
  }

  async function chooseFile(file?: File) {
    if (!file) return;
    try {
      const text = await file.text();
      setInputMode("file");
      setInputMode("file");
      setRaw(text);
      setSourceName(file.name);
      setSource(file.name.toLowerCase().includes("claude") ? "claude-code" : source);
      clearPipeline();
      setNotice({ kind: "success", text: file.name + " read in this browser. The original file has not been uploaded." });
    } catch {
      setNotice({ kind: "error", text: "This browser could not read the selected file." });
    }
  }

  function parseLocally() {
    if (!raw.trim()) {
      setNotice({ kind: "error", text: "Choose a JSONL file or paste chat text first." });
      return;
    }
    try {
      const markedSynthetic = sourceName.toLowerCase().includes("synthetic") || hasSyntheticMarker(raw);
      // The chat id comes from inside the file (Claude Code writes sessionId on every line), never from its name.
      // The parser refuses a file without one, and an Antigravity file, whose id only the CLI's discovery knows.
      const result = parseChatTextWithMeta(raw, { source, synthetic: markedSynthetic });
      if (result.turns.length === 0) {
        throw new Error("No chat turns were recognized. Check the selected source format.");
      }
      const next: ParsedChat = {
        meta: {
          sessionId: result.sessionId,
          chatHash: chatHash(source, result.sessionId),
          source,
          transcriptPath: sourceName,
          synthetic: markedSynthetic,
          ...(result.title ? { title: result.title } : {}),
        },
        turns: result.turns,
      };
      setParsed(next);
      setFeatureTitle(result.title?.trim() ?? "");
      setListingLabel(slugifyEnsLabel(result.title ?? ""));
      setRedacted(null);
      setRedactionCount(0);
      setLeakCount(null);
      setActiveDraft(null);
      setNotice({ kind: "success", text: "Parsed " + result.turns.length + " turns locally. No network request was made." });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Chat parsing failed." });
    }
  }

  function redactLocally() {
    if (!parsed) {
      setNotice({ kind: "error", text: "Parse the chat before running redaction." });
      return;
    }
    try {
      const result = redactCore(parsed.turns, { manualRedactions });
      const next: RedactedChat = {
        meta: {
          chatHash: parsed.meta.chatHash,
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
          : "Local rules redacted " + result.spans.length + " item(s). The raw chat is still only in this browser.",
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

  async function modelCaller(activeDevice: BrowserDevice) {
    if (!owner.trim()) throw new Error("Enter your ENS name, the one this browser is connected with.");
    if (!activeDevice.approval || activeDevice.approval.expiresAt <= Math.floor(Date.now() / 1000)) {
      throw new Error("Connect this browser before making hosted model calls.");
    }
    if (activeDevice.approval.device.toLowerCase() !== activeDevice.address.toLowerCase()) {
      throw new Error("The stored connection does not match this browser key. Connect this browser again.");
    }
    if (activeDevice.name !== normalize(owner.trim())) {
      throw new Error("Use the ENS name this browser is connected with.");
    }
    // The connected browser signs model calls with its own key: no MetaMask popup per call.
    return createBrowserModelCaller({
      apiUrl: publicApiBase,
      seller: activeDevice.name,
      account: privateKeyToAccount(activeDevice.privateKey),
    });
  }

  async function reviewWithModel() {
    if (!parsed) {
      setNotice({ kind: "error", text: "Parse a chat before asking for the signed privacy review." });
      return;
    }
    setBusy("review");
    try {
      const activeDevice = await ensureDevice();
      const callModel = await modelCaller(activeDevice);
      const reviewed = await redactChat(parsed, {
        manualRedactions,
        keepTerms: termsToKeep,
        modelCall: callModel,
      });
      const leaks = scanForLeaks(reviewed.turns);
      const next: RedactedChat = { meta: reviewed.meta, turns: reviewed.turns };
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
    if (!featureTitle.trim()) {
      setNotice({ kind: "error", text: "Add the listing title before extracting its graph." });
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
      const callModel = await modelCaller(activeDevice);
      const result = await extractChat(redacted, { modelCall: callModel });
      const createdAt = new Date().toISOString();
      const featureNode = reviewNode({
        id: crypto.randomUUID(),
        type: "listing",
        title: featureTitle.trim(),
        body: "",
        status: "proposed",
        synthetic: redacted.meta.synthetic,
        data: {},
        createdAt,
      });
      const chatNode = reviewNode(result.chatNode);
      const project = projectName.trim();
      const settings: PublishSettings = {
        label: listingLabel || slugifyEnsLabel(featureTitle),
        project,
        askPrice,
        packPrice,
        tags: listingTags,
      };
      const draft: DraftRecord = {
        ...result,
        id: featureNode.id,
        featureNode,
        chatNode,
        nodes: result.nodes.map((node) => reviewNode(node)),
        edges: [...result.edges, { src: featureNode.id, dst: chatNode.id, type: "BUILT_IN" }],
        createdAt,
        synthetic: redacted.meta.synthetic,
        sourceName,
        publishSettings: settings,
      };
      await saveDraft(draft);
      setDrafts(await listDrafts());
      setActiveDraft(draft);
      setListingLabel(settings.label);
      setProjectName(settings.project);
      setNotice({
        kind: "success",
        text: "Saved the proposed listing graph in this browser. Review and approve what will be published.",
      });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Signed extraction failed." });
    } finally {
      setBusy("");
    }
  }

  async function publishApprovedFeature() {
    if (!activeDraft) return;
    const normalizedOwner = normalizedEnsName(owner);
    // A project is optional (BMC-60). Older drafts defaulted to the seller's own name, which is never a project.
    const named = normalizedEnsName(projectName);
    const normalizedProject = named === normalizedOwner ? "" : named;
    const label = listingLabel.trim().toLowerCase();
    if (!normalizedOwner) return setNotice({ kind: "error", text: "Enter the ENS name this browser is connected with." });
    if (projectName.trim() && !named) return setNotice({ kind: "error", text: "Enter a valid ENS name for the project, or leave it empty." });
    if (!activeDraft.featureNode.title.trim()) return setNotice({ kind: "error", text: "The listing needs a title." });
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) return setNotice({ kind: "error", text: "Choose one listing label using letters, numbers, or internal hyphens." });
    if (!validPrice(askPrice) || !validPrice(packPrice)) return setNotice({ kind: "error", text: "Ask and pack prices must be positive USD values with at most four decimal places." });
    if (activeDraft.featureNode.status !== "approved") return setNotice({ kind: "error", text: "Approve the listing node before publishing; its title becomes the listing title." });
    const approvedKnowledge = activeDraft.nodes.filter((node) => node.status === "approved");
    if (approvedKnowledge.length === 0) return setNotice({ kind: "error", text: "Approve at least one knowledge node before publishing." });

    const approval = device?.approval;
    if (!device || !approval || approval.expiresAt <= Math.floor(Date.now() / 1000) || approval.device.toLowerCase() !== device.address.toLowerCase()) {
      return setNotice({ kind: "error", text: "Connect this browser in the seller dashboard before publishing." });
    }
    if (device.name !== normalizedOwner) return setNotice({ kind: "error", text: "Use the ENS name this browser is connected with." });
    const account = await currentMetaMaskAccount().catch(() => null);
    if (!account || !isAddressEqual(account, approval.owner)) {
      return setNotice({ kind: "error", text: "Connect the MetaMask account that controls this ENS name before publishing." });
    }

    const listing = normalizedEnsName(`${label}.${normalizedOwner}`);
    if (!listing) return setNotice({ kind: "error", text: "The listing ENS name could not be normalized." });
    const body = approvedPublishBody(activeDraft, normalizedOwner, normalizedProject, label, listing);
    const recordInput: ListingRecordInput = {
      owner: normalizedOwner,
      label,
      title: activeDraft.featureNode.title.trim(),
      project: normalizedProject,
      askPrice: askPrice.trim(),
      packPrice: packPrice.trim(),
      tags: listingTags,
      synthetic: activeDraft.synthetic,
    };

    setBusy("publish");
    setNotice({ kind: "info", text: "Signing and publishing the approved listing…" });
    try {
      const signed = await signPublish(body, privateKeyToAccount(device.privateKey));
      const response = await fetch(publicApiUrl("/api/publish"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(signed),
      });
      const result = await response.json().catch(() => ({})) as { error?: string; contentHash?: string };
      if (!response.ok) throw new Error(result.error || `The publish was refused (HTTP ${response.status}).`);

      setPublishedListing({ listing, title: activeDraft.featureNode.title, label, contentHash: result.contentHash ?? signed.contentHash, ensTransactions: [], recordsReady: false });
      setPendingEnsInput(recordInput);
      setNotice({ kind: "info", text: "Approved content is published. Confirm the Sepolia ENS record transactions to make the listing live." });
      try {
        const records = await writeListingEnsRecords(account, recordInput);
        setPublishedListing({ listing: records.listing, title: activeDraft.featureNode.title, label, contentHash: result.contentHash ?? signed.contentHash, ensTransactions: records.transactions, recordsReady: true });
        setPendingEnsInput(null);
        setNotice({ kind: "success", text: "Listing published and its ENS records are live." });
      } catch (error) {
        setNotice({ kind: "error", text: `The content is published, but the ENS records are not complete: ${error instanceof Error ? error.message : "ENS write failed."} Retry the record step below.` });
      }
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "The listing could not be published." });
    } finally {
      setBusy("");
    }
  }

  async function retryEnsWrites() {
    if (!pendingEnsInput || !device?.approval) return;
    setBusy("records");
    setNotice({ kind: "info", text: "Retrying the Sepolia ENS record writes…" });
    try {
      const records = await writeListingEnsRecords(device.approval.owner, pendingEnsInput);
      setPublishedListing((current) => current ? { ...current, listing: records.listing, ensTransactions: records.transactions, recordsReady: true } : current);
      setPendingEnsInput(null);
      setNotice({ kind: "success", text: "Listing ENS records are live." });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "The ENS record write failed again. Review the name permissions and retry." });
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
    anchor.download = redacted.meta.chatHash + "-redacted.jsonl";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const preview = redacted ? previewTurns(redacted.turns) : "";
  const browserModelAccess = Boolean(
    device?.approval &&
    device.approval.expiresAt > Math.floor(Date.now() / 1000) &&
    device.name === normalizedEnsName(owner),
  );

  if (publishedListing?.recordsReady) {
    return (
      <Root className={styles.page}>
        <section className={styles.pageHeading}>
          <div className={styles.pageHeadingCopy}>
            <p className={styles.pageEyebrow}>SELL / PUBLISHED</p>
            <h1>Your listing<br /><em>is live.</em></h1>
            <p className={styles.pageLede}>Approved content is stored and the listing records are written to Sepolia ENS.</p>
            {onBack ? <button type="button" className={styles.textButton} onClick={onBack}>Back to my listings</button> : null}
          </div>
          <aside className={styles.headingBoundary} aria-label="Publish receipt">
            <p className={styles.pageEyebrow}>PUBLISH RECEIPT</p>
            <strong>{publishedListing.listing}</strong>
            <p>Listing {publishedListing.label} · content {publishedListing.contentHash.slice(0, 12)}…</p>
          </aside>
        </section>
        <article className={styles.completePanel}>
          <span className={styles.completeMark}>✓</span>
          <div>
            <p className={styles.kicker}>PUBLISHED TO ENS</p>
            <h2>{publishedListing.listing}</h2>
            <p>Your approved listing and its prices are ready for buyers.</p>
            <div className={styles.actionRow}>
              <a className={styles.primaryButton} href={`/l/${encodeURIComponent(publishedListing.listing)}`}>View listing <span>↗</span></a>
              <button type="button" className={styles.secondaryButton} onClick={startNewSession}>Create another listing</button>
            </div>
            <div className={styles.shareLine}>
              <span>SHARE</span>
              <code>{publishedListing.title} · {publishedListing.listing} · /l/{publishedListing.listing}</code>
            </div>
            {publishedListing.ensTransactions.length ? (
              <details className={styles.evidenceDetails}>
                <summary>ENS transaction receipts ({publishedListing.ensTransactions.length})</summary>
                <ul className={styles.transactionList}>{publishedListing.ensTransactions.map((hash) => <li key={hash}><a href={`https://sepolia.etherscan.io/tx/${hash}`} target="_blank" rel="noreferrer">{hash.slice(0, 12)}…{hash.slice(-8)} ↗</a></li>)}</ul>
              </details>
            ) : null}
          </div>
        </article>
      </Root>
    );
  }

  return (
    <Root className={styles.page}>
      <section className={styles.pageHeading}>
        <div className={styles.pageHeadingCopy}>
          <p className={styles.pageEyebrow}>SELL / BROWSER WORKSPACE</p>
          <h1>Sell from your<br /><em>browser.</em></h1>
          <p className={styles.pageLede}>Import a chat from a project you own, approve the listing graph, set its prices, then publish it under your ENS name.</p>
        </div>
        <aside className={styles.headingBoundary} aria-label="Data boundary">
          <p className={styles.pageEyebrow}>DATA BOUNDARY</p>
          <strong>Raw chats stay here.</strong>
          <p>Only redacted turns reach signed AI review. Drafts stay in this browser.</p>
          {onBack ? <button type="button" className={styles.textButton} onClick={onBack}>Back to my listings</button> : null}
        </aside>
      </section>
      

      <section className={styles.steps} aria-label="Seller publish steps">
        <div className={parsed ? styles.stepDone : styles.step}><span>01</span><b>Parse</b><small>in browser</small></div>
        <div className={redacted ? styles.stepDone : styles.step}><span>02</span><b>Redact</b><small>on device</small></div>
        <div className={activeDraft ? styles.stepDone : styles.step}><span>03</span><b>Extract</b><small>signed request</small></div>
        <div className={activeDraft?.nodes.some((node) => node.status === "approved") ? styles.stepDone : styles.step}><span>04</span><b>Approve</b><small>listing graph</small></div>
        <div className={publishedListing ? styles.stepDone : styles.step}><span>05</span><b>Price</b><small>ENS records</small></div>
        <div className={publishedListing?.recordsReady ? styles.stepDone : styles.step}><span>06</span><b>Publish</b><small>owner signed</small></div>
      </section>

      <div className={styles.content}>
        <aside className={styles.sideColumn} aria-label="Saved drafts and browser setup">
          <article className={styles.sidePanel}>
            <div className={styles.draftHeader}>
              <div><p className={styles.kicker}>YOUR DRAFTS</p><h2>Saved drafts</h2></div>
              <span className={styles.draftCount}>{drafts.length}</span>
            </div>
            <button type="button" className={styles.primaryButton + " " + styles.newSessionButton} onClick={startNewSession}>
              + New listing
            </button>
            {drafts.length ? (
              <div className={styles.savedList}>
                {drafts.map((draft) => (
                  <button type="button" className={activeDraft?.id === draft.id ? styles.savedActive : styles.savedDraft} key={draft.id} onClick={() => openDraft(draft)}>
                    <span className={styles.savedTop}><b>{draft.sourceName}</b>{draft.synthetic ? <span className={styles.synthetic}>SYNTHETIC</span> : null}</span>
                    <small>{new Date(draft.createdAt).toLocaleDateString()} · {draft.nodes.length} nodes</small>
                    <code>{String(draft.chatNode.data?.chatHash ?? draft.chatNode.data?.sessionHash ?? "")}</code>
                  </button>
                ))}
              </div>
            ) : <p className={styles.emptySaved}>Saved drafts appear here after you import a chat. They stay in this browser.</p>}
          </article>

          <details className={styles.sidePanel + " " + styles.sideDetails}>
            <summary className={styles.sideDetailsSummary}>
              <span><small>DEVICE / LOCAL KEY</small><b>Browser signer</b></span>
              <span className={browserModelAccess ? styles.setupReady : styles.setupNeeded}>{browserModelAccess ? "Connected" : device ? "Connect needed" : "Setup needed"}</span>
            </summary>
            <p className={styles.sideIntro}>Create or load the device key stored in this browser’s IndexedDB.</p>
            {device ? (
              <div className={styles.deviceReady}>
                <span className={styles.statusDot} />
                <div><b>Browser key ready</b><small>Private key stays in this browser</small></div>
                <span className={styles.idbTag}>INDEXEDDB</span>
              </div>
            ) : <div className={styles.deviceEmpty}><span>◈</span><b>No browser key loaded</b><small>Private key stays on this device.</small></div>}
            <button type="button" className={styles.secondaryButtonWide} onClick={() => void createOrLoadDevice()} disabled={Boolean(busy)}>
              {busy === "device" ? "Opening IndexedDB…" : device ? "Reload browser device" : "Create browser device"}
            </button>
            <label className={styles.field}>
              <span>Your ENS name</span>
              <input value={owner} onChange={(event) => setOwner(event.target.value)} autoComplete="off" />
            </label>
            {browserModelAccess ? (
              <p className={styles.tinyNote}>Connected · hosted model calls are signed locally. Local parsing and drafts stay in this browser.</p>
            ) : (
              <p className={styles.tinyNote}>Hosted model calls are locked until this browser is connected with the ENS name above. <a href="/sell">Connect this browser in your seller dashboard ↗</a></p>
            )}
          </details>


        </aside>

        <section className={styles.mainColumn} aria-label="Import chats">
          <article className={styles.panel} id="sell-transcript-input">
            <div className={styles.panelHead}>
              <div><p className={styles.kicker}>01 / INPUT</p><h2>Import chats</h2></div>
            </div>
            <p className={styles.panelIntro}>Choose a chat file or paste it. It is read and parsed in this tab.</p>
            <div className={styles.inputMode} role="group" aria-label="Chat input method">
              <button type="button" className={inputMode === "file" ? styles.inputModeActive : styles.inputModeButton} aria-pressed={inputMode === "file"} onClick={() => selectInputMode("file")}>Choose file</button>
              <button type="button" className={inputMode === "paste" ? styles.inputModeActive : styles.inputModeButton} aria-pressed={inputMode === "paste"} onClick={() => selectInputMode("paste")}>Paste JSONL</button>
            </div>
            {inputMode === "file" ? (
              <>
                <label className={styles.dropZone}>
                  <input type="file" accept=".jsonl,application/jsonl,application/x-ndjson" onChange={(event) => void chooseFile(event.target.files?.[0])} />
                  <span className={styles.uploadMark}>＋</span>
                  <span><b>Choose a chat</b><small>JSONL · read locally in this browser</small></span>
                  <span className={styles.fileAction}>Browse files</span>
                </label>
                {raw ? <p className={styles.selectedFile}><span className={styles.statusDot} />{sourceName} · ready to parse</p> : null}
              </>
            ) : (
              <>
                <label className={styles.fieldLabel} htmlFor="transcript">Chat text</label>
                <textarea
                  id="transcript"
                  className={styles.codeInput}
                  value={raw}
                  spellCheck={false}
                  placeholder="Paste Claude Code or BuyMyChat local-agent JSONL here…"
                  onChange={(event) => {
                    setRaw(event.target.value);
                    setSourceName("Pasted chat");
                    clearPipeline();
                  }}
                />
              </>
            )}
            <details className={styles.optionsDetails}>
              <summary>Chat options</summary>
              <div className={styles.optionsContent}>
                <label className={styles.field}>
                  <span>Chat format</span>
                  <select value={source} onChange={(event) => { setSource(event.target.value as Source); clearPipeline(); }}>
                    <option value="claude-code">Claude Code</option>
                    <option value="local-agent">BuyMyChat local-agent</option>
                  </select>
                </label>

              </div>
            </details>
            <div className={styles.actionRow}>
              <button type="button" className={styles.primaryButton} onClick={parseLocally} disabled={!raw.trim()}>Parse in browser <span>→</span></button>
            </div>
            {parsed ? (
              <div className={styles.resultStrip}>
                <span className={styles.statusDot} />
                <span><b>{parsed.turns.length} turns parsed</b><small>chat {parsed.meta.chatHash} · {parsed.meta.source}</small></span>
                {parsed.meta.synthetic ? <span className={styles.synthetic}>SYNTHETIC</span> : null}
              </div>
            ) : null}
          </article>

          {parsed ? (
          <article className={styles.panel} id="sell-redaction-step">
            <div className={styles.panelHead}>
              <div><p className={styles.kicker}>02 / REDACTION</p><h2>Review what stays</h2></div>
              {redacted ? <span className={leakCount ? styles.warningTag : styles.safeTag}>{leakCount ? "CHECK REQUIRED" : "RULES APPLIED"}</span> : null}
            </div>
            <p className={styles.panelIntro}>Rules run on the parsed turns in memory. Add project-specific strings that should be removed before a model request.</p>
            <label className={styles.fieldLabel} htmlFor="manual-terms">Extra strings to redact <span>one per line</span></label>
            <textarea id="manual-terms" className={styles.smallInput} value={manualTerms} onChange={(event) => setManualTerms(event.target.value)} />
            <label className={styles.fieldLabel} htmlFor="keep-terms">Public terms to preserve during AI review <span>one per line</span></label>
            <textarea id="keep-terms" className={styles.smallInput} value={keepTerms} onChange={(event) => setKeepTerms(event.target.value)} />
            <div className={styles.actionRow}>
              <button type="button" className={styles.secondaryButton} onClick={redactLocally} disabled={!parsed}>Run local rules</button>
              <button type="button" className={styles.secondaryButton} onClick={() => void reviewWithModel()} disabled={!parsed || !browserModelAccess || Boolean(busy)}>
                {busy === "review" ? "Reviewing…" : "Signed AI privacy review"}
              </button>
              {redacted ? <button type="button" className={styles.textButton} onClick={exportRedacted}>Download redacted JSONL</button> : null}
            </div>
            {!browserModelAccess ? <p className={styles.aiLockNote}>Signed AI review needs a connected browser. <a href="/sell">Connect this browser in your seller dashboard ↗</a></p> : null}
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
          ) : null}

          {redacted || activeDraft ? (
          <article className={styles.panel} id="sell-draft-preview">
            <div className={styles.panelHead}>
              <div><p className={styles.kicker}>03 / SIGNED MODEL CALL</p><h2>Extract a draft graph</h2></div>
              <span className={styles.routeTag}>POST /api/model/extract</span>
            </div>
            <p className={styles.panelIntro}>Only redacted turns are sent for extraction. The result stays a local draft until you edit and approve the listing graph below.</p>
            {!activeDraft ? (
              <label className={styles.field}>
                <span>Listing title <small>becomes the listing node title</small></span>
                <input value={featureTitle} onChange={(event) => { setFeatureTitle(event.target.value); setListingLabel(slugifyEnsLabel(event.target.value)); }} maxLength={120} placeholder="What did this chat solve?" />
              </label>
            ) : null}
            <div className={styles.actionRow}>
              <button type="button" className={styles.primaryButton} onClick={() => void extractAndSave()} disabled={!redacted || !featureTitle.trim() || !browserModelAccess || Boolean(busy) || leakCount !== 0}>
                {busy === "extract" ? "Extracting…" : "Sign & extract redacted turns"}
                <span>→</span>
              </button>
              <span className={styles.signedNote}>Draft only · title required before extraction</span>
            </div>
            {activeDraft ? (
              <div className={styles.graphResult}>
                <div className={styles.resultHeader}>
                  <div><b>Approve the listing and useful knowledge</b><small>{activeDraft.nodes.length + 2} items · {activeDraft.edges.length} graph relations · {activeDraft.provenance.length} evidence links</small></div>
                  {activeDraft.synthetic ? <span className={styles.synthetic}>SYNTHETIC</span> : null}
                </div>
                <div className={styles.reviewList}>
                  {[activeDraft.featureNode, activeDraft.chatNode, ...activeDraft.nodes].map((node) => {
                    const quotes = activeDraft.provenance.filter((row) => row.nodeId === node.id && row.quote);
                    const isFeature = node.id === activeDraft.featureNode.id;
                    return (
                      <section className={isFeature ? styles.reviewFeature : styles.reviewNode} key={node.id}>
                        <div className={styles.reviewHeader}>
                          <span className={styles.nodeType}>{isFeature ? "LISTING TITLE" : node.type.replace("_", " ")}</span>
                          <span className={node.status === "approved" ? styles.reviewApproved : node.status === "rejected" ? styles.reviewRejected : styles.reviewProposed}>{node.status.toUpperCase()}</span>
                          {node.synthetic ? <span className={styles.synthetic}>SYNTHETIC</span> : null}
                        </div>
                        <label className={styles.field}>
                          <span>{isFeature ? "Listing title" : "Node title"}</span>
                          <input value={node.title} maxLength={120} onChange={(event) => {
                            updateReviewNode(node.id, { title: event.target.value });
                            if (isFeature) setFeatureTitle(event.target.value);
                          }} />
                        </label>
                        <label className={styles.field}>
                          <span>Summary</span>
                          <textarea className={styles.reviewBody} value={node.body} maxLength={5000} onChange={(event) => updateReviewNode(node.id, { body: event.target.value })} />
                        </label>
                        {quotes.length ? (
                          <details className={styles.evidenceDetails}>
                            <summary>Redacted source evidence ({quotes.length})</summary>
                            <div>{quotes.slice(0, 3).map((row, index) => <blockquote key={row.messageId + index}>{row.quote}</blockquote>)}</div>
                          </details>
                        ) : null}
                        <div className={styles.reviewActions}>
                          <button type="button" className={node.status === "approved" ? styles.approveSelected : styles.secondaryButton} onClick={() => updateReviewNode(node.id, { status: "approved" })}>Approve</button>
                          <button type="button" className={node.status === "rejected" ? styles.rejectSelected : styles.textButton} onClick={() => updateReviewNode(node.id, { status: "rejected" })}>Exclude</button>
                          {node.status !== "proposed" ? <button type="button" className={styles.textButton} onClick={() => updateReviewNode(node.id, { status: "proposed" })}>Reset</button> : null}
                        </div>
                      </section>
                    );
                  })}
                </div>
                <p className={styles.tinyNote}>Only approved nodes, their connected graph relations, and matching redacted evidence are published.</p>
                <details className={styles.jsonDetails}>
                  <summary>Preview exact content to publish</summary>
                  <pre>{JSON.stringify(approvedPublishBody(
                    activeDraft,
                    normalizedEnsName(owner),
                    normalizedEnsName(projectName),
                    listingLabel,
                    normalizedEnsName(`${listingLabel}.${owner}`),
                  ), null, 2)}</pre>
                </details>
                <details className={styles.jsonDetails}>
                  <summary>Inspect extraction objects</summary>
                  <pre>{JSON.stringify({ featureNode: activeDraft.featureNode, chatNode: activeDraft.chatNode, nodes: activeDraft.nodes, edges: activeDraft.edges, provenance: activeDraft.provenance, usage: activeDraft.usage }, null, 2)}</pre>
                </details>
              </div>
            ) : null}
          </article>
          ) : null}

          {activeDraft && !publishedListing?.recordsReady ? (
            <article className={styles.panel} id="sell-publish-settings">
              <div className={styles.panelHead}>
                <div><p className={styles.kicker}>05 / PRICE & PUBLISH</p><h2>Set up your listing</h2></div>
                <span className={styles.routeTag}>OWNER SIGNATURE · SEPOLIA ENS</span>
              </div>
              <p className={styles.panelIntro}>Review the public name and prices. Publishing stores approved content, then MetaMask asks you to write the listing’s ENS records.</p>
              <div className={styles.publishFields}>
                <label className={styles.field}>
                  <span>Listing ENS label</span>
                  <input value={listingLabel} maxLength={63} onChange={(event) => updatePublishSettings({ label: slugifyEnsLabel(event.target.value) })} placeholder="my-feature" />
                </label>
                <label className={styles.field}>
                  <span>Project ENS name</span>
                  <input value={projectName} onChange={(event) => updatePublishSettings({ project: event.target.value })} placeholder="Optional: project.you.buymychat.eth" autoComplete="off" />
                </label>
                <label className={styles.field}>
                  <span>Ask price · USD</span>
                  <input inputMode="decimal" value={askPrice} onChange={(event) => updatePublishSettings({ askPrice: event.target.value })} placeholder="0.05" />
                </label>
                <label className={styles.field}>
                  <span>Pack price · USD</span>
                  <input inputMode="decimal" value={packPrice} onChange={(event) => updatePublishSettings({ packPrice: event.target.value })} placeholder="1.00" />
                </label>
                <label className={styles.field}>
                  <span>Tags <small>comma separated</small></span>
                  <input value={listingTags} onChange={(event) => updatePublishSettings({ tags: event.target.value })} placeholder="typescript, agents, debugging" />
                </label>
                <label className={styles.field}>
                  <span>Paid to</span>
                  <input value={normalizedEnsName(owner) || ""} readOnly placeholder="Your ENS name" />
                </label>
              </div>
              <div className={styles.ensPreview}>
                <p className={styles.kicker}>ENS RECORD PREVIEW</p>
                <strong>{listingLabel || "your-listing"}.{normalizedEnsName(owner) || "you.buymychat.eth"}</strong>
                <div><code>description</code><span>{activeDraft.featureNode.title || "Listing title"}</span></div>
                <div><code>url</code><span>{publicApiUrl(`/api/l/${encodeURIComponent(`${listingLabel || "your-listing"}.${normalizedEnsName(owner) || "you.buymychat.eth"}`)}`)}</span></div>
                <div><code>eth.buymychat.price</code><span>{askPrice || "—"} USD</span></div>
                <div><code>eth.buymychat.pack_price</code><span>{packPrice || "—"} USD</span></div>
                <div><code>eth.buymychat.tags</code><span>{listingTags || "No tags"}</span></div>
                <div><code>eth.buymychat.synthetic</code><span>{String(activeDraft.synthetic)}</span></div>
                <div><code>eth.buymychat.project</code><span>{projectName || "No project"}</span></div>
              </div>
              {publishedListing && !publishedListing.recordsReady ? (
                <div className={styles.publishPending} role="status">
                  <div><b>Approved content is stored. ENS records are still pending.</b><p>Retry the ENS write after checking your ENS name and Sepolia wallet connection. The content will not be uploaded again.</p></div>
                  <button type="button" className={styles.secondaryButton} onClick={() => void retryEnsWrites()} disabled={Boolean(busy)}>{busy === "records" ? "Writing records…" : "Retry ENS records"}</button>
                </div>
              ) : null}
              <div className={styles.actionRow}>
                <button type="button" className={styles.primaryButton} onClick={() => void publishApprovedFeature()} disabled={Boolean(busy) || !activeDraft.featureNode.title.trim() || activeDraft.featureNode.status !== "approved" || !activeDraft.nodes.some((node) => node.status === "approved") || !validPrice(askPrice) || !validPrice(packPrice) || Boolean(publishedListing)}>
                  {busy === "publish" ? "Waiting for wallet…" : "Publish approved listing"}<span>→</span>
                </button>
                  <span className={styles.signedNote}>{activeDraft.featureNode.status === "approved" && activeDraft.nodes.some((node) => node.status === "approved") ? "Listing and at least one knowledge node approved" : "Approve the listing and at least one knowledge node first"}</span>
              </div>
            </article>
          ) : null}
        </section>
      </div>

      <div className={styles.notice + " " + styles[notice.kind]} role={notice.kind === "error" ? "alert" : "status"}>
        <span className={styles.noticeGlyph}>{notice.kind === "success" ? "✓" : notice.kind === "error" ? "!" : "i"}</span>
        <p>{notice.text}</p>
      </div>

      
    </Root>
  );
}
