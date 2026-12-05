import type { Metadata } from "next";
import BuyDashboard from "./buy-dashboard";
import { PixelMarginArt } from "@/components/PixelMarginArt";

export const metadata: Metadata = {
  title: "Buy · BuyMyChat",
  description: "Set up buying from your browser and manage its HBAR pocket.",
};

export default function BuyPage() {
  return (
    <>
      <PixelMarginArt side="left" layout="buy" />
      <PixelMarginArt side="right" layout="buy" />
      <BuyDashboard />
    </>
  );
}
