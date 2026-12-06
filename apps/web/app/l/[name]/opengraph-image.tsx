import { ImageResponse } from "next/og";
import { OG } from "../../og-palette";
import { usdLabel } from "@/lib/listing-ens";
import { loadListing } from "./listing-data";

// A listing's Open Graph image (BMC-42): its title, ENS name, seller and the prices of the products on sale, read live
// like the page. Colors come from og-palette.ts.

export const alt = "A BuyMyChat listing: its ENS name and the prices of the products on sale";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const revalidate = 300;

export default async function ListingOpengraphImage({ params }: { params: Promise<{ name: string }> }) {
  const listing = await loadListing((await params).name).catch(() => null);
  const published = listing?.state === "published" ? listing : null;
  const prices = published
    ? ([["Ask", published.prices.ask], ["Pack", published.prices.pack], ["Chats", published.prices.chats]] as const).filter(([, usd]) => usd)
    : [];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 64, background: OG.canvas, color: OG.cream, fontFamily: "Helvetica, Arial, sans-serif" }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 28 }}>
          <span style={{ fontWeight: 700 }}>buymychat<span style={{ color: OG.coral }}>.</span></span>
          {published?.synthetic ? <span style={{ color: OG.peach }}>Synthetic demo data</span> : <span style={{ color: OG.cyan }}>Listing</span>}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ display: "flex", fontSize: 60, fontWeight: 700, lineHeight: 1.08, letterSpacing: -2 }}>{published?.title ?? "A BuyMyChat listing"}</div>
          {listing && listing.state !== "missing" ? <div style={{ display: "flex", fontSize: 30, fontFamily: "monospace", color: OG.cyan }}>{listing.name}</div> : null}
          {published ? <div style={{ display: "flex", fontSize: 26, color: OG.peach }}>Sold by {published.seller}</div> : null}
        </div>
        <div style={{ display: "flex", gap: 18 }}>
          {prices.length ? prices.map(([label, usd]) => (
            <div key={label} style={{ display: "flex", gap: 12, padding: "14px 22px", border: `2px solid ${OG.line}`, borderRadius: 14, fontSize: 30 }}>
              <span style={{ color: OG.peach }}>{label}</span><span style={{ fontFamily: "monospace" }}>${usdLabel(usd)}</span>
            </div>
          )) : <div style={{ display: "flex", fontSize: 26, color: OG.peach }}>Ask, Pack and Chats, paid with x402 on Hedera</div>}
        </div>
      </div>
    ),
    size,
  );
}
