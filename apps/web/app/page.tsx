import { HeroPixelBridge } from "../components/HeroPixelBridge";
import { AgentLogosMarquee } from "../components/AgentLogosMarquee";
import { FeaturesIsometricBento } from "../components/FeaturesIsometricBento";
import { FeaturesBranchDiagram } from "../components/FeaturesBranchDiagram";
import { PartnerLogo, type PartnerName } from "../components/PartnerLogo";
import { CopyCommand } from "../components/ui/copy-command";
import { EmptyState, StatTile } from "../components/ui/utility";
import { SyntheticBadge, TxLink } from "../components/ui/domain";
import { EnsName } from "../components/ui/ens-name";
import { BenchmarkSpotlight } from "../components/BenchmarkSpotlight";
import { countSales, getSql, handleListings, handleSales } from "@buymychat/agents";
import "./home.css";
import "./home-palette.css";
import "./home-features.css";
import "./how-it-works.css";
import "./faq-footer.css";

export const revalidate = 30;

type LiveListing = { listing: string; title: string | null; synthetic: boolean; nodeCount: number };
type LiveSale = { listing: string; kind: string; txId: string; createdAt: string };

const BUILT_ON: Array<{ name: PartnerName; label: string }> = [
  { name: "hedera", label: "Hedera" },
  { name: "x402", label: "x402" },
  { name: "blocky402", label: "Blocky402" },
  { name: "ens", label: "ENS" },
  { name: "particle", label: "ParticleCS" },
  { name: "bloxchain", label: "Bloxchain" },
  { name: "metamask", label: "MetaMask" },
];
const CHATS_FROM: Array<{ name: PartnerName; label: string }> = [
  { name: "claude", label: "Claude Code" },
  { name: "codex", label: "Codex" },
  { name: "antigravity", label: "Antigravity" },
];

const SALE_KINDS: Record<string, string> = { ask: "Ask", pack: "Pack", chats: "Chats", broker: "Broker Ask" };

// Each source fails on its own: a down store or a missing env var shows that tile's empty state, never an error page.
async function attempt<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch {
    return null;
  }
}

async function readBody<T>(handler: () => Promise<{ status: number; body: unknown }>): Promise<T | null> {
  const result = await attempt(handler);
  return result?.status === 200 ? (result.body as T) : null;
}

async function liveData() {
  const [listings, sales, salesCount] = await Promise.all([
    readBody<{ listings: LiveListing[] }>(() => handleListings(getSql())),
    readBody<{ sales: LiveSale[] }>(() => handleSales(getSql())),
    attempt(() => countSales(getSql())),
  ]);
  return {
    listings: listings?.listings ?? null,
    // undefined: the sales read failed; null: no sale yet.
    latestSale: sales ? sales.sales[0] ?? null : undefined,
    salesCount,
    ledgerTopic: process.env.HCS_LEDGER_TOPIC_ID?.trim() || null,
  };
}

export default async function HomePage() {
  const live = await liveData();
  const sale = live.latestSale;

  return (
    <main className="home-page">
      <section className="hero">
        <div className="hero-stage">
          <HeroPixelBridge side="left" />
          <div className="hero-copy">
            <h1>Human expertise from<br /><AgentLogosMarquee /> chats,<br /><em>ready for agents to use.</em></h1>
            <p className="hero-lede">Claude Code deletes chats after 30 days. Sell your build insights as knowledge packs agents can buy.</p>
            <div className="hero-actions">
              <a className="button button-primary" href="/listings">Listings <span aria-hidden="true">→</span></a>
              <a className="button button-secondary" href="/sell">Sell <span aria-hidden="true">↗</span></a>
            </div>
          </div>
          <HeroPixelBridge side="right" />
        </div>
      </section>

      <section className="built-on" aria-label="Built on">
        <div className="wrap built-on-row" tabIndex={0} aria-label="Built on and chats from">
          <div className="built-on-group built-on-group--built" role="group" aria-label="Built on">
            <span className="stat-label">Built on</span>
            <ul>{BUILT_ON.map((p) => <li key={p.name}><PartnerLogo name={p.name} size={30} decorative />{p.label}</li>)}</ul>
          </div>
          <div className="built-on-group built-on-group--chats" role="group" aria-label="Chats from">
            <span className="stat-label">Chats from</span>
            <ul>{CHATS_FROM.map((p) => <li key={p.name}><PartnerLogo name={p.name} size={30} decorative />{p.label}</li>)}</ul>
          </div>
        </div>
      </section>

      <BenchmarkSpotlight />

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

      <section className="stats-band" aria-labelledby="stats-title">
        <h2 id="stats-title" className="sr-only">Live market stats</h2>
        <div className="wrap stats-grid">
          {live.listings?.length ? (
            <StatTile label="Listings" value={live.listings.length} source="Store" />
          ) : (
            <EmptyState title="Listings" description={live.listings ? "No listings are published yet." : "The listing count is unavailable right now."} />
          )}
          {live.salesCount ? (
            <StatTile label="Sales" value={live.salesCount} source="Store" />
          ) : (
            <EmptyState title="Sales" description={live.salesCount === 0 ? "No sales have settled yet." : "The sales count is unavailable right now."} />
          )}
          {sale ? (
            <div className="latest-sale">
              <span className="stat-label">Latest sale</span>
              <strong>{SALE_KINDS[sale.kind] ?? sale.kind} · <EnsName name={sale.listing} href={sale.kind === "broker" ? undefined : `/l/${sale.listing}`} /></strong>
              <span><TxLink txId={sale.txId} /> · {new Date(sale.createdAt).toISOString().slice(0, 16).replace("T", " ")} UTC</span>
            </div>
          ) : (
            <EmptyState title="Latest sale" description={sale === null ? "No sale has settled yet." : "The latest sale is unavailable right now."} />
          )}
          {live.ledgerTopic ? (
            <StatTile
              label="HCS ledger"
              value={<a className="ui-mono-link" href={`https://hashscan.io/testnet/topic/${encodeURIComponent(live.ledgerTopic)}`} target="_blank" rel="noreferrer">{live.ledgerTopic}<span className="sr-only"> on HashScan (testnet)</span></a>}
              source="HCS"
            />
          ) : (
            <EmptyState title="HCS ledger" description="The ledger topic is unavailable right now." />
          )}
        </div>
        <p className="wrap stats-note">Every sale settles with x402 on Hedera testnet. The counts include our own test buys.</p>
      </section>

      <section className="section listings-section" aria-labelledby="names-title">
        <div className="wrap">
          <div className="section-heading">
            <p className="eyebrow">Live on ENS</p>
            <h2 id="names-title">Every listing is<br /><em>an ENS name.</em></h2>
            <p className="section-copy">A listing&apos;s name is <code>&lt;label&gt;.&lt;seller&gt;</code>. Buyers and agents look it up on ENS, then buy its Ask, Pack or Chats.</p>
          </div>
          {live.listings?.length ? (
            <div className="listing-grid">
              {live.listings.slice(0, 4).map((listing, i) => (
                <article className="listing-card" key={listing.listing}>
                  <span className="listing-number">{String(i + 1).padStart(2, "0")} / LISTING</span>
                  <h3>{listing.title ?? listing.listing}</h3>
                  <EnsName name={listing.listing} href={`/l/${listing.listing}`} />
                  <div className="listing-bottom">
                    <span>{listing.nodeCount} nodes</span>
                    {listing.synthetic ? <SyntheticBadge /> : null}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <EmptyState
              title={live.listings ? "No listings yet" : "Listings are unavailable right now"}
              description={live.listings ? "The first published listing will show up here." : "Try again shortly."}
              action={<a className="button button-secondary" href="/sell">Sell</a>}
            />
          )}
          <div className="listings-more">
            <a className="button button-secondary" href="/listings">Listings <span aria-hidden="true">→</span></a>
          </div>
        </div>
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
              <p>Sell and buy from Claude Code or any MCP client, with a hard spend cap.</p>
              <div className="access-mcp-commands">
                <div className="access-mcp-command">
                  <span>Hosted · no install</span>
                  <CopyCommand command="claude mcp add --transport http buymychat https://buymychat.vercel.app/api/mcp" />
                </div>
                <div className="access-mcp-command">
                  <span>Local package</span>
                  <CopyCommand command="claude mcp add buymychat -- npx -y buymychat-mcp" />
                </div>
              </div>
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
