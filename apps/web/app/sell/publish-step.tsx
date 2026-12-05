"use client";

import { useEffect, useMemo, useState } from "react";
import { createPublicClient, getAddress, http, isAddressEqual, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { checkOverwrite, signPublish, type PublishedNode } from "@buymychat/vault/core";
import type { BrowserDevice } from "@buymychat/wallet/browser";
import { PartnerLogo } from "@/components/PartnerLogo";
import { getEthereumProvider } from "@/lib/browser-wallet";
import { parseGithub } from "@/lib/github";
import { publicApiBase, publicApiUrl } from "@/lib/public-api";
import { READY, publishProject, uploadChat } from "@/lib/sell-deps";
import type { DraftChat, ListingDraft, PublishSettings } from "@/lib/sell-drafts";
import { checkListingRecords, listingRecordValues, writeListingEnsRecords, type ListingRecordInput } from "@/lib/sell-ens";
import { LinkCard, RepoCard } from "./rich-links";
import type { Notice } from "./sell-workbench";
import styles from "./sell.module.css";

const ensClient = createPublicClient({ chain: sepolia, transport: http() });
const MAX_PUBLISH_BYTES = 512 * 1024;

/** What `POST /api/publish` receives: approved nodes, links between them and their quotes, nothing else. */
export function publishBody(draft: ListingDraft, seller: string, listing: string) {
  const nodes = draft.nodes
    .filter((node) => node.status === "approved")
    .map(({ status: _status, synthetic: _synthetic, ...node }) => node);
  const ids = new Set(nodes.map((node) => node.id));
  return {
    // Wire names until BMC-79 changes the signed Publish message: owner is the seller, featureId the label, sessionHash the chat id.
    owner: seller,
    featureId: draft.rootId,
    project: publishProject(draft.settings.project, seller),
    listing,
    synthetic: draft.nodes.some((node) => node.synthetic),
    nodes,
    edges: draft.edges.filter((edge) => ids.has(edge.src) && ids.has(edge.dst)),
    provenance: draft.provenance.filter((row) => ids.has(row.nodeId)).map(({ chatHash, ...row }) => ({ ...row, sessionHash: chatHash })),
  };
}

/** The MetaMask account, asking for access only if this site has none (no chain switch: the ENS writer moves to Sepolia). */
async function walletAccount(): Promise<Address> {
  const accounts = await getEthereumProvider().request({ method: "eth_requestAccounts" }) as string[];
  if (!accounts[0]) throw new Error("MetaMask didn't return an account.");
  return getAddress(accounts[0]);
}

/** Projects that list this seller in eth.buymychat.members (only those are offered, Agent context §6). */
async function eligibleProjects(seller: string): Promise<string[]> {
  const response = await fetch(publicApiUrl("/api/listings"), { cache: "no-store" });
  if (!response.ok) return [];
  const body = await response.json() as { listings?: Array<{ project?: string | null }> };
  const projects = [...new Set((body.listings ?? []).map((l) => l.project).filter((p): p is string => Boolean(p) && p !== seller))].slice(0, 30);
  const checks = await Promise.all(projects.map(async (project) => {
    const members = await ensClient.getEnsText({ name: normalize(project), key: "eth.buymychat.members" }).catch(() => null);
    return members?.split(",").map((m) => m.trim().toLowerCase()).includes(seller.toLowerCase()) ? project : null;
  }));
  return checks.filter((p): p is string => Boolean(p));
}

/** A listing label can't be a project's name (both live at <label>.<seller>). */
async function isProjectName(name: string): Promise<boolean> {
  const members = await ensClient.getEnsText({ name: normalize(name), key: "eth.buymychat.members" }).catch(() => null);
  return Boolean(members?.trim());
}

export default function PublishStep({ draft, chats, seller, device, onSettings, onPublished, onNotice }: {
  draft: ListingDraft;
  chats: DraftChat[];
  seller: string;
  device: BrowserDevice;
  onSettings: (patch: Partial<PublishSettings>) => void;
  onPublished: (published: NonNullable<ListingDraft["published"]>) => void;
  onNotice: (notice: Notice) => void;
}) {
  const [projects, setProjects] = useState<string[] | null>(null);
  const [busy, setBusy] = useState("");
  const [overwrite, setOverwrite] = useState<PublishedNode[] | null>(null);
  const settings = draft.settings;
  const listing = `${draft.label}.${seller}`;
  const githubRef = parseGithub(settings.github);
  const github = githubRef ? `${githubRef.owner}/${githubRef.repo}` : null;

  useEffect(() => {
    let active = true;
    void eligibleProjects(seller).then((list) => { if (active) setProjects(list); }).catch(() => { if (active) setProjects([]); });
    return () => { active = false; };
  }, [seller]);

  const records: ListingRecordInput = {
    owner: seller,
    label: draft.label,
    title: draft.title.trim(),
    project: settings.project,
    askPrice: settings.askPrice,
    packPrice: settings.packPrice,
    chatsPrice: READY.chatUpload ? settings.chatsPrice : "",
    tags: settings.tags,
    synthetic: draft.nodes.some((node) => node.synthetic),
    github: github ?? "",
    links: settings.links.filter((link) => link.label.trim() || link.url.trim()),
  };
  const body = useMemo(() => publishBody(draft, seller, listing), [draft, seller, listing]);
  const bodyBytes = new TextEncoder().encode(JSON.stringify(body)).length;
  const root = draft.nodes.find((node) => node.id === draft.rootId);
  const approvedKnowledge = draft.nodes.filter((node) => node.status === "approved" && node.id !== draft.rootId && node.type !== "chat").length;
  const problem =
    root?.status !== "approved" ? "Approve the listing title in step 3." :
    approvedKnowledge === 0 ? "Approve at least one node in step 3." :
    settings.github && !github ? "The GitHub repo should look like owner/repo." :
    bodyBytes > MAX_PUBLISH_BYTES ? `This listing is ${Math.ceil(bodyBytes / 1024)} KB; one publish takes 512 KB. Move some nodes to another listing, or reject some.` :
    checkListingRecords(records);

  async function writeRecords(account: Address) {
    setBusy("records");
    onNotice({ kind: "info", text: "Confirm the ENS record transactions in MetaMask (Sepolia)…" });
    const written = await writeListingEnsRecords(account, records);
    return written.listing;
  }

  async function publish(confirmed = false) {
    if (problem) return onNotice({ kind: "error", text: problem });
    setBusy("check");
    try {
      if (await isProjectName(listing)) throw new Error(`${listing} is already a project name. Choose another label for this listing.`);
      const account = await walletAccount();
      if (!device.approval || !isAddressEqual(account, device.approval.owner)) {
        throw new Error(`Switch MetaMask to the wallet that owns ${seller} (${device.approval?.owner ?? "unknown"}). It signs the ENS records.`);
      }
      if (!confirmed) {
        const check = await checkOverwrite(publicApiBase, listing, body.nodes.map((node) => node.id));
        if (check.missing.length) { setOverwrite(check.missing); setBusy(""); return; }
      }
      setOverwrite(null);

      setBusy("publish");
      onNotice({ kind: "info", text: "Signing with this browser and uploading the approved nodes…" });
      const signed = await signPublish(body, privateKeyToAccount(device.privateKey));
      const response = await fetch(publicApiUrl("/api/publish"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(signed) });
      const reply = await response.json().catch(() => ({})) as { error?: string; contentHash?: string };
      // If the upload fails, nothing is written to ENS.
      if (!response.ok) throw new Error(reply.error ?? `The publish was refused (HTTP ${response.status}).`);
      const published = { listing, contentHash: reply.contentHash ?? signed.contentHash, at: new Date().toISOString(), recordsReady: false };
      onPublished(published);

      const chatProblem = await uploadChats();
      try {
        await writeRecords(account);
        onPublished({ ...published, recordsReady: true });
        onNotice(chatProblem ? { kind: "error", text: `${listing} is live, but ${chatProblem}` } : { kind: "success", text: `${listing} is live.` });
      } catch (error) {
        onNotice({ kind: "error", text: `Published, but the ENS records aren't written yet: ${error instanceof Error ? error.message : "the transaction failed"}. Retry below.` });
      }
    } catch (error) {
      onNotice({ kind: "error", text: error instanceof Error ? error.message : "The listing couldn't be published." });
    } finally {
      setBusy("");
    }
  }

  /** Each approved full chat its nodes quote goes up in its own signed request (§7.14). Returns a problem, or "". */
  async function uploadChats(): Promise<string> {
    if (!READY.chatUpload) return "";
    const quoted = new Set(body.provenance.map((row) => row.sessionHash));
    const failed: string[] = [];
    for (const chat of chats.filter((c) => c.fullChat && quoted.has(c.chatHash))) {
      onNotice({ kind: "info", text: `Uploading the full chat “${chat.title}”…` });
      try {
        await uploadChat(device, { seller, listing, chatHash: chat.chatHash, sha256: chat.fullChat!.sha256, jsonl: chat.fullChat!.jsonl });
      } catch (error) {
        failed.push(`“${chat.title}”: ${error instanceof Error ? error.message : "upload failed"}`);
      }
    }
    return failed.length ? `these full chats weren't uploaded: ${failed.join("; ")}. Publish again to retry.` : "";
  }

  async function retryRecords() {
    try {
      await writeRecords(await walletAccount());
      onPublished({ ...draft.published!, recordsReady: true });
      onNotice({ kind: "success", text: `${listing} is live.` });
    } catch (error) {
      onNotice({ kind: "error", text: error instanceof Error ? error.message : "The ENS write failed again." });
    } finally {
      setBusy("");
    }
  }

  const setLink = (index: number, patch: Partial<{ label: string; url: string }>) =>
    onSettings({ links: settings.links.map((link, i) => i === index ? { ...link, ...patch } : link) });
  const validLinks = records.links.filter((link) => { try { return new URL(link.url).protocol === "https:" && link.label.trim(); } catch { return false; } });

  return (
    <article className={styles.panel} id="sell-publish">
      <div className={styles.panelHead}>
        <div><p className={styles.kicker}>Step 4</p><h2>Price and publish</h2></div>
        <span className={styles.routeTag}><PartnerLogo name="ens" size={13} decorative /> {listing}</span>
      </div>
      <p className={styles.panelIntro}>This browser signs the upload, then MetaMask writes the listing&apos;s ENS records on Sepolia. Leave a price empty to not sell that product.</p>

      <div className={styles.priceRow}>
        {([["askPrice", "Ask", "one question, answered with citations"], ["packPrice", "Pack", "every node as Markdown and JSON"], ["chatsPrice", "Chats", "the redacted full chats"]] as const).map(([key, name, hint]) => (
          <label key={key} className={styles.priceField}>
            <span>{name}<small>{hint}</small></span>
            <span className={styles.priceInput}>
              <i>$</i>
              <input
                inputMode="decimal"
                value={key === "chatsPrice" && !READY.chatUpload ? "" : settings[key]}
                placeholder={key === "chatsPrice" && !READY.chatUpload ? "coming soon" : "not for sale"}
                disabled={key === "chatsPrice" && !READY.chatUpload}
                onChange={(event) => onSettings({ [key]: event.target.value.trim() })}
              />
              <i>USD</i>
            </span>
          </label>
        ))}
      </div>

      <div className={styles.publishFields}>
        <label className={styles.field}>
          <span>Project <small>optional</small></span>
          <select value={settings.project} onChange={(event) => onSettings({ project: event.target.value })}>
            <option value="">No project</option>
            {(projects ?? []).map((project) => <option key={project} value={project}>{project}</option>)}
          </select>
          <small className={styles.fieldHint}>
            {projects === null ? "Looking for projects that list you as a member…" : projects.length ? "Only projects that list you as a member are offered." : "No project lists you as a member yet."}
            {" "}{READY.members ? null : <span className={styles.comingSoon}>Create a project · coming soon</span>}
          </small>
        </label>
        <label className={styles.field}>
          <span>Tags <small>comma separated</small></span>
          <input value={settings.tags} onChange={(event) => onSettings({ tags: event.target.value })} placeholder="x402, hedera, payments" />
        </label>
        <label className={styles.field}>
          <span><PartnerLogo name="github" size={14} decorative /> GitHub repo <small>optional</small></span>
          <input value={settings.github} onChange={(event) => onSettings({ github: event.target.value })} placeholder="owner/repo" aria-invalid={Boolean(settings.github) && !github} />
        </label>
        <div className={styles.field}>
          <span>Paid to</span>
          <div className={styles.paidTo}><PartnerLogo name="ens" size={14} decorative /> {seller} <small>every sale pays your name&apos;s locked address</small></div>
        </div>
      </div>

      <div className={styles.linksEditor}>
        <span className={styles.fieldLabel}>Links <span>up to 5, https only</span></span>
        {settings.links.map((link, index) => (
          <div key={index} className={styles.linkRow}>
            <input value={link.label} maxLength={40} placeholder="Docs" aria-label="Link label" onChange={(event) => setLink(index, { label: event.target.value })} />
            <input value={link.url} placeholder="https://…" aria-label="Link URL" onChange={(event) => setLink(index, { url: event.target.value.trim() })} />
            <button type="button" className={styles.textButton} onClick={() => onSettings({ links: settings.links.filter((_, i) => i !== index) })}>Remove</button>
          </div>
        ))}
        {settings.links.length < 5 ? <button type="button" className={styles.textButton} onClick={() => onSettings({ links: [...settings.links, { label: "", url: "" }] })}>+ Add a link</button> : null}
      </div>

      {github || validLinks.length ? (
        <div className={styles.richPreview}>
          {github ? <RepoCard repo={github} /> : null}
          {validLinks.map((link) => <LinkCard key={link.url + link.label} label={link.label} url={link.url} />)}
        </div>
      ) : null}

      <div className={styles.ensPreview}>
        <p className={styles.kicker}><PartnerLogo name="ens" size={13} decorative /> ENS records MetaMask will write</p>
        <strong>{listing}</strong>
        {listingRecordValues(records, listing).map(([key, value]) => (
          <div key={key}><code>{key}</code><span>{value || <em>empty: not set</em>}</span></div>
        ))}
      </div>
      <details className={styles.jsonDetails}>
        <summary>The exact content that will be uploaded ({Math.ceil(bodyBytes / 1024)} KB of 512 KB)</summary>
        <pre>{JSON.stringify(body, null, 2)}</pre>
      </details>

      {overwrite ? (
        <div className={styles.overwriteWarning} role="alertdialog" aria-labelledby="overwrite-title">
          <b id="overwrite-title">Publishing replaces the whole listing.</b>
          <p>{listing} already holds {overwrite.length} {overwrite.length === 1 ? "node" : "nodes"} this draft doesn&apos;t have, maybe imported on another device. Publishing deletes {overwrite.length === 1 ? "it" : "them"}:</p>
          <ul>{overwrite.slice(0, 8).map((node) => <li key={node.id}>{node.title} <small>{node.type}</small></li>)}{overwrite.length > 8 ? <li>and {overwrite.length - 8} more</li> : null}</ul>
          <div className={styles.actionRow}>
            <button type="button" className={styles.rejectSelected} onClick={() => void publish(true)}>Publish and replace them</button>
            <button type="button" className={styles.textButton} onClick={() => setOverwrite(null)}>Cancel</button>
          </div>
        </div>
      ) : null}

      {draft.published && !draft.published.recordsReady ? (
        <div className={styles.publishPending} role="status">
          <div><b>Published. The ENS records aren&apos;t written yet.</b><p>Buyers see “published, not priced” until they are. Retrying doesn&apos;t upload again.</p></div>
          <button type="button" className={styles.secondaryButton} disabled={Boolean(busy)} onClick={() => void retryRecords()}>{busy === "records" ? "Waiting for MetaMask…" : "Write the ENS records"}</button>
        </div>
      ) : null}

      <div className={styles.actionRow}>
        <button type="button" className={styles.primaryButton} disabled={Boolean(busy) || Boolean(problem)} onClick={() => void publish()}>
          {busy === "check" ? "Checking…" : busy === "publish" ? "Publishing…" : busy === "records" ? "Waiting for MetaMask…" : draft.published ? "Publish again" : "Publish"} <span>→</span>
        </button>
        <span className={problem ? styles.fieldError : styles.signedNote}>{problem ?? `${approvedKnowledge} approved nodes · signed by this browser, then one MetaMask step`}</span>
      </div>
    </article>
  );
}
