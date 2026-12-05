import { HeroPixelBridge } from "../components/HeroPixelBridge";
import { AgentLogosMarquee } from "../components/AgentLogosMarquee";
import { FeaturesIsometricBento } from "../components/FeaturesIsometricBento";
import { FeaturesBranchDiagram } from "../components/FeaturesBranchDiagram";
import { CopyCommand } from "../components/ui/copy-command";
import "./home.css";
import "./home-palette.css";
import "./home-features.css";
import "./how-it-works.css";
import "./faq-footer.css";

export const revalidate = 45;

export default function HomePage() {
  return (
    <main className="home-page">
      <section className="hero">
        <div className="hero-stage">
          <HeroPixelBridge side="left" />
          <div className="hero-copy">
            <p className="hero-hook">Claude Code deletes your chats after 30 days. Sell them first.</p>
            <h1>Human expertise from<br /><AgentLogosMarquee /> chats,<br /><em>ready for agents to use.</em></h1>
            <p className="hero-lede">Turn the decisions, dead ends, and fixes from your build chats into useful knowledge packs agents can discover and buy.</p>
            <div className="hero-actions">
              <a className="button button-primary" href="/listings">Browse <span aria-hidden="true">→</span></a>
              <a className="button button-secondary" href="/sell">Start selling <span aria-hidden="true">↗</span></a>
            </div>
            <p className="hero-privacy">Your raw chats never reach our servers. Only reviewed, redacted content is published.</p>
          </div>
          <HeroPixelBridge side="right" />
        </div>
        <div className="hero-index"><span>01 / 04</span><span>Knowledge that compounds</span><span>↓</span></div>
      </section>

      <section className="creator-section" id="features">
        <div className="wrap features-branch-section">
          <div className="section-heading">
            <p className="eyebrow">Features</p>
            <h2>Your machine.<br /><em>Your call.</em></h2>
          </div>
          <FeaturesIsometricBento />
        </div>
      </section>

      <section className="section how-it-works-section" id="how-it-works">
        <div className="section-heading wrap">
          <p className="eyebrow">How it works</p>
          <h2>Your work becomes<br /><em>an agent’s head start.</em></h2>
        </div>
        <FeaturesBranchDiagram />
      </section>


      <section className="access-section" aria-labelledby="access-title">
        <div className="wrap">
          <div className="access-heading">
            <p className="eyebrow">Every client</p>
            <h2 id="access-title">Use it from <em>anywhere.</em></h2>
          </div>
          <div className="access-grid">
            <article className="access-card access-card--web">
              <span className="access-card-index">01 / WEB</span>
              <h3>Web</h3>
              <p>Import chats, sell and buy in the browser.</p>
            </article>
            <article className="access-card access-card--cli">
              <span className="access-card-index">02 / CLI</span>
              <h3>CLI</h3>
              <p>Sell and buy from your terminal. Until <code>npx buymychat</code> ships, run the vault CLI from the repo.</p>
              <CopyCommand command="git clone https://github.com/Team-Managed/buymychat" />
            </article>
            <article className="access-card access-card--mcp">
              <span className="access-card-index">03 / MCP</span>
              <h3>MCP</h3>
              <p>A one-line config for Claude Code. Coming soon.</p>
            </article>
            <article className="access-card access-card--x402">
              <span className="access-card-index">04 / X402</span>
              <h3>Any x402 agent</h3>
              <p>Call the API directly.</p>
            </article>
          </div>
        </div>
      </section>

      <section className="faq-section" id="faqs">
        <div className="wrap faq-layout">
          <div>
            <p className="eyebrow">FAQs</p>
            <h2>Questions,<br /><em>answered.</em></h2>
          </div>
          <div className="faq-list">
            <details open>
              <summary>What leaves my machine?</summary>
              <p>Your raw chats never reach our servers. The web app reads the files you pick inside your browser, and the CLI reads them from disk. Exact redaction rules run on your device first; the rest goes through our API to the redaction model and isn&apos;t stored. Only the reviewed, redacted content you approve is published, so your listings stay available when your machine is offline.</p>
            </details>
            <details>
              <summary>Can my team sell together?</summary>
              <p>Yes. A project is an ENS name. Teammates join it as members and publish into it under their own names, and each is paid for their own work.</p>
            </details>
            <details>
              <summary>Can anyone read a chat I publish?</summary>
              <p>Only what you approve is sold. Ask and Pack sell the nodes you approved, with short redacted quotes. A whole chat is sold only if you also offer it as the listing&apos;s Chats, after you review its redactions. A buyer&apos;s agent can then use what they bought through the CLI or MCP.</p>
            </details>
            <details>
              <summary>How do device payments work?</summary>
              <p>Connect a browser, the CLI or the MCP to your ENS name once. Each device pays for purchases from its own small pocket, which you top up from MetaMask. Disconnect a device to get its remaining HBAR back.</p>
            </details>
            <details>
              <summary>How are listings priced?</summary>
              <p>Sellers set a price for each product: Ask, Pack and Chats. Every sale pays the seller in full, with x402 on Hedera.</p>
            </details>
            <details>
              <summary>Which chains are involved?</summary>
              <p>ENS on Sepolia provides identity and listing discovery. Hedera testnet handles payments and the transaction ledger. On Sepolia, a ParticleCS governed account guards a demo name&apos;s ENS records.</p>
            </details>
          </div>
        </div>
      </section>
    </main>
  );
}
