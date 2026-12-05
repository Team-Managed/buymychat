import type { Metadata } from "next";
import SellWorkbench from "./sell-workbench";
import { PixelMarginArt } from "@/components/PixelMarginArt";

export const metadata: Metadata = {
  title: "Sell · BuyMyChat",
  description: "Prepare creator-owned sessions for listing. Drafts stay in this browser.",
  robots: { index: false, follow: false },
};

export default function SellPage() {
  return (
    <>
      <PixelMarginArt side="left" layout="sell" />
      <PixelMarginArt side="right" layout="sell" />
      <SellWorkbench />
    </>
  );
}
