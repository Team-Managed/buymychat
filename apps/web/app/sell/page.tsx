import type { Metadata } from "next";
import CreatorDashboard from "./creator-dashboard";
import { PixelMarginArt } from "@/components/PixelMarginArt";

export const metadata: Metadata = {
  title: "Sell · BuyMyChat",
  description: "Set up your seller identity and manage your BuyMyChat listings.",
  robots: { index: false, follow: false },
};

export default function SellPage() {
  return (
    <>
      <PixelMarginArt side="left" layout="sell" />
      <PixelMarginArt side="right" layout="sell" />
      <CreatorDashboard />
    </>
  );
}
