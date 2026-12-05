"use client";

import { useEffect, useState } from "react";
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { PartnerLogo } from "@/components/PartnerLogo";
import { publicApiUrl } from "@/lib/public-api";
import { listingExistsVia, membersCalls, projectRecordCalls } from "@buymychat/wallet/ens-records";
import { getEthereumProvider } from "@/lib/browser-wallet";
import { publicApiBase } from "@/lib/public-api";
import { sendEnsCalls, sepoliaChain } from "@/lib/sell-ens";
import styles from "./seller-dashboard.module.css";

const ensClient = createPublicClient({ chain: sepolia, transport: http() });
const ENS_NAME = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

type Project = { name: string; members: string[] };

async function walletChain() {
  const accounts = await getEthereumProvider().request({ method: "eth_requestAccounts" }) as string[];
  if (!accounts[0]) throw new Error("MetaMask didn't return an account.");
  return sepoliaChain(accounts[0] as `0x${string}`);
}

const errorText = (error: unknown) => (error as { code?: number })?.code === 4001 ? "You declined in MetaMask." : error instanceof Error ? error.message : "The ENS write failed.";

/** Projects under this seller's name, which this wallet owns, with their members read live from ENS. */
async function ownedProjects(seller: string): Promise<Project[]> {
  const response = await fetch(publicApiUrl("/api/listings"), { cache: "no-store" });
  if (!response.ok) throw new Error(`Projects are unavailable (HTTP ${response.status}).`);
  const body = await response.json() as { listings?: Array<{ project?: string | null }> };
  const names = [...new Set((body.listings ?? []).map((l) => l.project).filter((p): p is string => Boolean(p) && p!.endsWith(`.${seller}`)))];
  return Promise.all(names.map(async (name) => {
    const members = await ensClient.getEnsText({ name: normalize(name), key: "eth.buymychat.members" }).catch(() => null);
    return { name, members: (members ?? "").split(",").map((m) => m.trim()).filter(Boolean) };
  }));
}

function ProjectMembers({ project }: { project: Project }) {
  const [saved, setSaved] = useState(project.members);
  const [members, setMembers] = useState(project.members);
  const [adding, setAdding] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const changed = members.join(",") !== saved.join(",");

  async function save() {
    setBusy(true);
    setNote("");
    try {
      const chain = await walletChain();
      await sendEnsCalls(chain, await membersCalls(project.name, members, { client: chain.client }));
      setSaved(members);
      setNote("Saved on ENS.");
    } catch (error) {
      setNote(errorText(error));
    } finally {
      setBusy(false);
    }
  }
  const candidate = adding.trim().toLowerCase();
  const canAdd = ENS_NAME.test(candidate) && !members.includes(candidate);

  return (
    <div className={styles.projectCard}>
      <div className={styles.projectHead}>
        <b><PartnerLogo name="ens" size={14} decorative /> {project.name}</b>
        <span className={styles.muted}>{members.length} {members.length === 1 ? "member" : "members"}</span>
      </div>
      {members.length ? (
        <ul className={styles.memberList}>
          {members.map((member) => (
            <li key={member}>
              <code>{member}</code>
              <button type="button" className={styles.buttonQuiet} onClick={() => setMembers(members.filter((m) => m !== member))}>Remove</button>
            </li>
          ))}
        </ul>
      ) : <p className={styles.priceNote}>No members yet, so nobody can publish into it. Add yourself first.</p>}
      <div className={styles.memberAdd}>
        <input className={styles.input} value={adding} placeholder="tyra.buymychat.eth" aria-label="Seller to add" onChange={(event) => setAdding(event.target.value)} />
        <button type="button" className={styles.buttonSecondary} disabled={!canAdd} onClick={() => { setMembers([...members, candidate]); setAdding(""); }}>Add</button>
      </div>
      <div className={styles.editorActions}>
        <button type="button" className={styles.buttonPrimary} disabled={!changed || busy || !members.length} onClick={() => void save()}>
          {busy ? "Waiting for MetaMask…" : "Save with MetaMask"}
        </button>
        {changed ? <button type="button" className={styles.buttonQuiet} onClick={() => setMembers(saved)}>Undo</button> : null}
        {note ? <span className={styles.muted}>{note}</span> : null}
      </div>
    </div>
  );
}

/**
 * The Members box for each project this wallet owns (Agent context §6). MetaMask signs the change with BMC-60's
 * membersCalls; until that merges, the box shows the live list and saving reads "coming soon".
 */
/** Create a project under the seller's name with BMC-60's projectRecordCalls; the seller is its first member. */
function CreateProject({ seller, onCreated }: { seller: string; onCreated: (project: Project) => void }) {
  const [label, setLabel] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  async function create() {
    setBusy(true);
    setNote("");
    try {
      const chain = await walletChain();
      const built = await projectRecordCalls(
        { seller, label, description, members: [], apiUrl: publicApiBase },
        { client: chain.client, wallet: chain.account, isListing: listingExistsVia(publicApiBase) },
      );
      await sendEnsCalls(chain, built.calls);
      onCreated({ name: built.project, members: [seller] });
    } catch (error) {
      setNote(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.projectCard}>
      <div className={styles.projectHead}><b>New project</b><span className={styles.muted}>{label || "label"}.{seller}</span></div>
      <input className={styles.input} value={label} placeholder="my-app" aria-label="Project label" onChange={(event) => setLabel(event.target.value.toLowerCase())} />
      <input className={styles.input} value={description} placeholder="What the codebase is" aria-label="Project description" onChange={(event) => setDescription(event.target.value)} />
      <div className={styles.editorActions}>
        <button type="button" className={styles.buttonPrimary} disabled={busy || !label || !description.trim()} onClick={() => void create()}>{busy ? "Waiting for MetaMask…" : "Create with MetaMask"}</button>
        {note ? <span className={styles.errorText}>{note}</span> : <span className={styles.muted}>You become its first member.</span>}
      </div>
    </div>
  );
}

export default function MembersBox({ seller }: { seller: string }) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let active = true;
    ownedProjects(seller)
      .then((list) => { if (active) setProjects(list); })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Projects are unavailable."); });
    return () => { active = false; };
  }, [seller]);

  return (
    <div className={styles.section}>
      <div className={styles.sectionHead}>
        <div><p className={styles.eyebrow}>Projects you own</p><h2>Members</h2></div>
        <button type="button" className={styles.buttonQuiet} onClick={() => setCreating(!creating)}>{creating ? "Close" : "Create a project"}</button>
      </div>
      <p className={styles.priceNote}>Owners decide who&apos;s a member. Only members can publish into a project. Nobody is paid for being an owner or a member: each listing pays its own seller.</p>
      {creating ? <div className={styles.projectGrid}><CreateProject seller={seller} onCreated={(project) => { setProjects((list) => [project, ...(list ?? [])]); setCreating(false); }} /></div> : null}
      {error ? <div className={styles.errorState} role="alert"><strong>Projects could not be loaded.</strong><span>{error}</span></div>
        : projects === null ? <p className={styles.loading} role="status">Loading your projects…</p>
        : projects.length ? <div className={styles.projectGrid}>{projects.map((project) => <ProjectMembers key={project.name} project={project} />)}</div>
        : <p className={styles.loading}>You don&apos;t own a project with listings yet. A project is optional: a listing can stand alone.</p>}
    </div>
  );
}
