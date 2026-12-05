import { FeaturePixelScene } from "./FeaturePixelScene";

type FeaturePart = string | { name: string; domain: string; src?: string };
interface FeatureRow { id: string; tag: string; title: FeaturePart[]; desc: string; visual: "vault" | "publish" | "device" | "royalty" | "governance"; }
const brand = (name: string, domain: string, src?: string): FeaturePart => ({ name, domain, src });

const FEATURE_ROWS: FeatureRow[] = [
  {
    id: "vault", tag: "01 · LOCAL REDACTION → PUBLISHED KNOWLEDGE",
    title: ["Clean ", brand("Claude Code", "claude.com", "https://cdn.simpleicons.org/claudecode/D97757"), ", ", brand("Codex", "openai.com", "https://appicons.co/assets/ai/ea434b96e758/svg/codex-color.svg"), " & ", brand("Antigravity", "antigravity.google", "https://developers.google.com/static/focus/images/antigravity-icon_1440.png"), " chats on your machine. Publish approved notes to ", brand("Neon", "neon.tech"), "."],
    desc: "Sensitive details are removed on your machine before a hosted OpenAI model reviews the cleaned text. You approve the extracted feature before publishing it. Neon Cloud Store receives only approved notes, links, and short redacted quotes; raw sessions stay on your machine.",
    visual: "vault",
  },
  {
    id: "cloud", tag: "02 · REVIEW BEFORE PUBLISHING",
    title: ["Check the source. Then publish to ", brand("ENS", "ens.domains"), "."],
    desc: "Every extracted decision or fix links back to its source turn, so you can inspect the context before approval. Your review determines which notes become a listing, while provenance stays attached for buyers to follow back to the original conversation.",
    visual: "publish",
  },
  {
    id: "ens", tag: "03 · DEVICES & PROJECTS",
    title: ["Connect a device to your ", brand("ENS", "ens.domains"), " name."],
    desc: "Pair a CLI or MCP client with an ENS identity without putting a wallet key in a file. Project membership lets teammates publish under their own names; each creator keeps their listing and earnings tied to their identity.",
    visual: "device",
  },
  {
    id: "hedera", tag: "04 · PAYMENTS & CREDIT",
    title: ["Pay via ", brand("Hedera", "hedera.com"), ". Send 30% upstream."],
    desc: "Agents pay through Blocky402 on Hedera for the answer or knowledge slice they need. When a creator forks an existing pack, 30% of the sale flows upstream through the lineage so original contributors can keep earning from the work their ideas helped create.",
    visual: "royalty",
  },
  {
    id: "particlecs", tag: "05 · ACCOUNT RULES",
    title: ["Set account rules with ", brand("ParticleCS", "particlecs.com"), " and ", brand("Bloxchain", "bloxchain.app"), "."],
    desc: "A Bloxchain governed account from ParticleCS holds the ENS records of our demo name. A connected device may update listing records such as the price, while a change to the payout address is rejected on-chain. Listing updates stay convenient, and the payout stays protected.",
    visual: "governance",
  },
];

function renderParts(parts: FeaturePart[]) {
  return parts.map((part, index) => typeof part === "string" ? part : (
    <span className="feature-inline-logo" key={index}>
      <img src={part.src || "https://img.logo.dev/" + part.domain + "?token=pk_BZOhereATUe11DHE7ILvBg&format=webp&retina=true"} alt="" loading="lazy" />
      <span>{part.name}</span>
    </span>
  ));
}

export function FeaturesIsometricBento() {
  return <div className="feature-alt-list">
    {FEATURE_ROWS.map((row, idx) => <article className={"feature-alt-row " + (idx % 2 === 1 ? "is-reversed" : "")} key={row.id}>
      <div className="feature-alt-visual">
        <FeaturePixelScene kind={row.visual} />
      </div>
      <div className="feature-alt-copy">
        <span className="feature-alt-tag">{row.tag}</span>
        <h3>{renderParts(row.title)}</h3>
        <p>{row.desc}</p>
      </div>
    </article>)}
  </div>;
}
