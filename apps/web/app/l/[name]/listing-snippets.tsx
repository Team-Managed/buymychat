import { CopyCommand } from "@/components/ui/copy-command";
import { PartnerLogo } from "@/components/PartnerLogo";
import { publicApiBase } from "@/lib/public-api";
import type { Prices } from "./listing-data";
import "../../home.css";

// "Use it from anywhere": the same listing from the CLI, the MCP and any x402 agent (Agent context 7.16), in the
// landing page's access cards. Only the products on sale get a snippet.

const QUESTION = "What did you decide, and why?";

export default function ListingSnippets({ listing, prices }: { listing: string; prices: Prices }) {
  const products = (["pack", "chats"] as const).filter((product) => prices[product]);
  // Asks are sold through the broker (BMC-92), so the Ask snippets ask it, not this listing.
  const paidPath = prices.ask ? "/api/broker/ask" : products[0] ? `/api/l/${listing}/${products[0]}` : null;
  const askBody = `-H "Content-Type: application/json" -d '{"question":"${QUESTION}"}'`;
  const curl = paidPath && (prices.ask ? `curl -i -X POST ${publicApiBase}${paidPath} ${askBody}` : `curl -i ${publicApiBase}${paidPath}`);
  if (!curl) return null;
  return (
    <section className="access-section" aria-labelledby="anywhere-title">
      <div className="access-heading">
        <p className="eyebrow">Every client</p>
        <h2 id="anywhere-title">Use it from <em>anywhere.</em></h2>
      </div>
      <div className="access-grid">
        <article className="access-card access-card--web">
          <span className="access-card-index">01 / WEB</span>
          <h3>Web</h3>
          <p>Use the panel at the top of this page. Nothing is paid until you confirm the price.</p>
        </article>
        <article className="access-card access-card--cli">
          <span className="access-card-index">02 / CLI</span>
          <h3>CLI</h3>
          {prices.ask ? <CopyCommand command={`buymychat ask "${QUESTION}"`} /> : null}
          {products.map((product) => <CopyCommand key={product} command={`buymychat buy ${listing} ${product}`} />)}
        </article>
        <article className="access-card access-card--mcp">
          <span className="access-card-index">03 / MCP</span>
          <h3>MCP</h3>
          {prices.ask ? <CopyCommand command={`ask({ question: "${QUESTION}" })`} /> : null}
          {products.map((product) => <CopyCommand key={product} command={`buy({ listing: "${listing}", product: "${product}" })`} />)}
        </article>
        <article className="access-card access-card--x402">
          <span className="access-card-index">04 / X402</span>
          <h3><PartnerLogo name="x402" decorative /> Any x402 agent</h3>
          <p>The first call answers 402 with the price in its PAYMENT-REQUIRED header. Pay it, then send the same call again with the signed payment.</p>
          <CopyCommand command={curl} />
          <CopyCommand command={curl.replace("curl -i", `curl -H "PAYMENT-SIGNATURE: <signed payment>"`)} />
        </article>
      </div>
    </section>
  );
}
