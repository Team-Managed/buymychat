"use client";

import { useEffect, useState } from "react";
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { PartnerLogo } from "@/components/PartnerLogo";
import { publicApiUrl } from "@/lib/public-api";
import { READY } from "@/lib/sell-deps";
import styles from "./seller-dashboard.module.css";

const ensClient = createPublicClient({ chain: sepolia, transport: http() });
const ENS_NAME = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

type Project = { name: string; members: string[] };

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
  const [members, setMembers] = useState(project.members);
  const [adding, setAdding] = useState("");
  const changed = members.join(",") !== project.members.join(",");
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
        <button type="button" className={styles.buttonPrimary} disabled={!changed || !READY.members} title={READY.members ? undefined : "Saving members lands with BMC-60"}>
          {READY.members ? "Save with MetaMask" : "Save with MetaMask · coming soon"}
        </button>
        {changed ? <button type="button" className={styles.buttonQuiet} onClick={() => setMembers(project.members)}>Undo</button> : null}
      </div>
    </div>
  );
}

/**
 * The Members box for each project this wallet owns (Agent context §6). MetaMask signs the change with BMC-60's
 * membersCalls; until that merges, the box shows the live list and saving reads "coming soon".
 */
export default function MembersBox({ seller }: { seller: string }) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState("");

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
        <button type="button" className={styles.buttonQuiet} disabled={!READY.members} title={READY.members ? undefined : "Creating a project lands with BMC-60"}>{READY.members ? "Create a project" : "Create a project · soon"}</button>
      </div>
      <p className={styles.priceNote}>Owners decide who&apos;s a member. Only members can publish into a project. Nobody is paid for being an owner or a member: each listing pays its own seller.</p>
      {error ? <div className={styles.errorState} role="alert"><strong>Projects could not be loaded.</strong><span>{error}</span></div>
        : projects === null ? <p className={styles.loading} role="status">Loading your projects…</p>
        : projects.length ? <div className={styles.projectGrid}>{projects.map((project) => <ProjectMembers key={project.name} project={project} />)}</div>
        : <p className={styles.loading}>You don&apos;t own a project with listings yet. A project is optional: a listing can stand alone.</p>}
    </div>
  );
}
