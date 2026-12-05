import type { Metadata } from "next";
import BrowserCheck from "./browser-check";

export const metadata: Metadata = {
  title: "Browser workbench · BuyMyChat",
  description: "Run the transcript pipeline in your browser.",
};

export default function BrowserCheckPage() {
  return <BrowserCheck />;
}