import { CopyCommand } from "@/components/ui/copy-command";
import { PartnerLogo } from "@/components/PartnerLogo";
import { publicApiBase } from "@/lib/public-api";
import type { Prices } from "./listing-data";
import "../../home.css";

// "Use it from anywhere": the same listing from the CLI, the MCP and any x402 agent (Agent context 7.16), in the
// landing page's access cards. Only the products on sale get a snippet.

export default function ListingSnippets({ listing, prices }: { listing: string; prices: Prices }) {
  const products = (["pack", "chats"] as const).filter((product) => prices[product]);
  // Questions go to the broker (BMC-92) through the page's "Ask the broker" link, so these show the listing's own products.
  const route = products[0] ? `${publicApiBase}/api/l/${listing}/${products[0]}` : null;
  if (!route) return null;
  return (
    <section className="access-section" aria-labelledby="anywhere-title">
      <div className="access-heading">
        <p className="eyebrow">Every client</p>
        <h2 id="anywhere-title">Use it from <em>anywhere.</em></h2>
      </div>
      <div className="access-grid access-grid--wide">
        <article className="access-card access-card--web">
          <span className="access-card-index">01 / WEB</span>
          <h3>Web</h3>
          <p>Use the panel at the top of this page. Nothing is paid until you confirm the price.</p>
        </article>
        <article className="access-card access-card--cli">
          <span className="access-card-index">02 / CLI</span>
          <h3>CLI</h3>
          {products.map((product) => <CopyCommand highlight key={product} command={`buymychat buy \\\n  ${listing} \\\n  ${product}`} />)}
        </article>
        <article className="access-card access-card--mcp">
          <span className="access-card-index">03 / MCP</span>
          <h3>MCP</h3>
          {products.map((product) => <CopyCommand highlight key={product} command={`buy({\n  listing: "${listing}",\n  product: "${product}",\n})`} />)}
        </article>
        <article className="access-card access-card--x402">
          <span className="access-card-index">04 / X402</span>
          <h3><PartnerLogo name="x402" decorative /> Any x402 agent</h3>
          <p>The first call answers 402 with the price in its PAYMENT-REQUIRED header. Pay it, then send the same call again with the signed payment.</p>
          <CopyCommand highlight command={`curl -i \\\n  ${route}`} />
          <CopyCommand highlight command={`curl -i \\\n  -H "PAYMENT-SIGNATURE: <signed payment>" \\\n  ${route}`} />
        </article>
      </div>
    </section>
  );
}
