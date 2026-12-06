import { FeaturePixelScene } from "./FeaturePixelScene";

type FeaturePart = string | { name: string; domain: string; src?: string } | { lineBreak: true };
interface FeatureRow { id: string; tag: string; title: FeaturePart[]; desc: string; visual: "vault" | "publish" | "device" | "payment" | "governance"; }
const brand = (name: string, domain: string, src?: string): FeaturePart => ({ name, domain, src });
const LOGO_DEV = (domain: string) => `https://img.logo.dev/${domain}?token=pk_BZOhereATUe11DHE7ILvBg&format=png&retina=true&theme=dark&trimpad=0`;

const FEATURE_ROWS: FeatureRow[] = [
  {
    id: "vault", tag: "01 · LOCAL REDACTION → PUBLISHED KNOWLEDGE",
    title: ["Clean ", brand("Claude Code", "claude.com", "https://cdn.simpleicons.org/claudecode/D97757"), ", ", brand("Codex", "openai.com", "https://appicons.co/assets/ai/ea434b96e758/svg/codex-color.svg"), " & ", brand("Antigravity", "antigravity.google", "https://developers.google.com/static/focus/images/antigravity-icon_1440.png"), " chats on your machine. Publish approved notes to ", brand("Neon", "neon.tech"), "."],
    desc: "Sensitive details are removed on your machine before a hosted OpenAI model reviews the cleaned text. You review the extracted nodes before publishing. Neon receives only approved nodes, links and short redacted quotes; raw chats stay on your machine.",
    visual: "vault",
  },
  {
    id: "cloud", tag: "02 · REVIEW BEFORE PUBLISHING",
    title: ["Check the source. Then publish to ", brand("ENS", "ens.domains"), "."],
    desc: "Every extracted decision or fix links back to its source turn, so you can inspect the context before approval. Your review determines which notes become a listing, while provenance stays attached for buyers to follow back to the original chat.",
    visual: "publish",
  },
  {
    id: "mcp", tag: "03 · DEVICES & PROJECTS",
    title: ["Connect a device to your ", { lineBreak: true }, brand("ENS", "ens.domains"), " name."],
    desc: "Connect a browser, the CLI or the MCP to your buymychat.eth name without putting a wallet key in a file. Project members publish under their own names, and each listing pays its own seller.",
    visual: "device",
  },
  {
    id: "hedera", tag: "04 · PAYMENTS",
    title: ["Pay via ", brand("Hedera", "hedera.com", "/brand/hedera-transparent.svg"), ". The seller gets it all."],
    desc: "Buyers and their agents pay with x402 on Hedera, through Blocky402, for exactly what they need: one Ask, a Pack or the Chats. Every sale pays the seller in full, at the address of their buymychat.eth name, and every payment has a HashScan link.",
    visual: "payment",
  },
  {
    id: "particlecs", tag: "05 · ACCOUNT RULES",
    title: ["Set account rules with ", brand("ParticleCS", "particlecs.com", "/brand/particlecs-transparent.svg"), " and ", brand("Bloxchain", "bloxchain.app"), "."],
    desc: "A Bloxchain governed account from ParticleCS holds the ENS records of our demo name. A connected device may update listing records such as the price, while a change to the name's ETH address is rejected on-chain. Listing updates stay convenient, and the address sales are paid to stays protected.",
    visual: "governance",
  },
];

function renderParts(parts: FeaturePart[]) {
  return parts.map((part, index) => typeof part === "string" ? part : "lineBreak" in part ? <br key={index} /> : (
    <span className="feature-inline-logo" key={index}>
      <img src={part.src || LOGO_DEV(part.domain)} alt="" loading="lazy" />
      <span>{part.name}</span>
    </span>
  ));
}

export function FeaturesIsometricBento() {
  return <div className="feature-alt-list">
    {FEATURE_ROWS.map((row, idx) => <article className={"feature-alt-row feature-alt-row--" + row.id + " " + (idx % 2 === 1 ? "is-reversed" : "")} key={row.id}>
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
