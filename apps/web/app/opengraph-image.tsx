import { ImageResponse } from "next/og";

// The landing page's Open Graph image (BMC-42). An image can't read CSS variables, so the colors below are the landing
// palette's own values (home-palette.css and globals.css): canvas, cream, cyan and coral.
const CANVAS = "#000000";
const CREAM = "#FDFCDC";
const CYAN = "#00AFB9";
const PEACH = "#FED9B7";

export const alt = "BuyMyChat: buy what other developers' coding-agent chats learned, on buymychat.eth";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: CANVAS, color: CREAM, fontFamily: "Helvetica, Arial, sans-serif" }}>
        <div style={{ display: "flex", fontSize: 34, fontWeight: 700, letterSpacing: -1 }}>buymychat<span style={{ color: "#F07167" }}>.</span></div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ display: "flex", fontSize: 68, fontWeight: 700, lineHeight: 1.05, letterSpacing: -3 }}>Human expertise from coding-agent chats,</div>
          <div style={{ display: "flex", fontSize: 68, lineHeight: 1.05, letterSpacing: -3, color: CYAN }}>ready for agents to use.</div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 28, color: PEACH }}>
          <span>Ask · Pack · Chats, paid with x402 on Hedera</span>
          <span style={{ fontFamily: "monospace", color: CREAM }}>buymychat.eth</span>
        </div>
      </div>
    ),
    size,
  );
}
