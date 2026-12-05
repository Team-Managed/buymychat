import { ImageResponse } from "next/og";
import { usdLabel } from "@/lib/listing-ens";
import { loadListing } from "./listing-data";

// A listing's Open Graph image (BMC-42): its title, ENS name, seller and the prices of the products on sale, read live
// like the page. An image can't read CSS variables, so the colors are the landing palette's own values.
const CANVAS = "#000000";
const CREAM = "#FDFCDC";
const CYAN = "#00AFB9";
const PEACH = "#FED9B7";
const LINE = "#0f3a4a";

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
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 64, background: CANVAS, color: CREAM, fontFamily: "Helvetica, Arial, sans-serif" }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 28 }}>
          <span style={{ fontWeight: 700 }}>buymychat<span style={{ color: "#F07167" }}>.</span></span>
          {published?.synthetic ? <span style={{ color: PEACH }}>Synthetic demo data</span> : <span style={{ color: CYAN }}>Listing</span>}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ display: "flex", fontSize: 60, fontWeight: 700, lineHeight: 1.08, letterSpacing: -2 }}>{published?.title ?? "A BuyMyChat listing"}</div>
          {listing && listing.state !== "missing" ? <div style={{ display: "flex", fontSize: 30, fontFamily: "monospace", color: CYAN }}>{listing.name}</div> : null}
          {published ? <div style={{ display: "flex", fontSize: 26, color: PEACH }}>Sold by {published.seller}</div> : null}
        </div>
        <div style={{ display: "flex", gap: 18 }}>
          {prices.length ? prices.map(([label, usd]) => (
            <div key={label} style={{ display: "flex", gap: 12, padding: "14px 22px", border: `2px solid ${LINE}`, borderRadius: 14, fontSize: 30 }}>
              <span style={{ color: PEACH }}>{label}</span><span style={{ fontFamily: "monospace" }}>${usdLabel(usd)}</span>
            </div>
          )) : <div style={{ display: "flex", fontSize: 26, color: PEACH }}>Ask, Pack and Chats, paid with x402 on Hedera</div>}
        </div>
      </div>
    ),
    size,
  );
}
