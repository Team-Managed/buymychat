import type { Metadata } from "next";
import { notFound } from "next/navigation";
import BrowserCheck from "./browser-check";

// A manual test page for the browser pipeline (BMC-58): local only, like the rest of /kit (Agent context 7.12).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Browser workbench · BuyMyChat",
  description: "Run the transcript pipeline in your browser.",
};

export default function BrowserCheckPage() {
  if (process.env.BUYMYCHAT_LOCAL !== "1") notFound();
  return <BrowserCheck />;
}
