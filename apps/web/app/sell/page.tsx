import type { Metadata } from "next";
import SellerDashboard from "./seller-dashboard";
import { PixelMarginArt } from "@/components/PixelMarginArt";

export const metadata: Metadata = {
  title: "Sell · BuyMyChat",
  description: "Import your coding-agent chats, review them in your browser and publish a listing under your <label>.buymychat.eth name.",
  robots: { index: false, follow: false },
};

export default function SellPage() {
  return (
    <>
      <PixelMarginArt side="left" layout="sell" />
      <PixelMarginArt side="right" layout="sell" />
      <SellerDashboard />
    </>
  );
}
