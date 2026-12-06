import { EmptyState } from "@/components/ui/utility";
import { PixelMarginArt } from "@/components/PixelMarginArt";
import "./home-palette.css";

// The site-wide 404 (BMC-42). /l/<name> has its own, which says no listing has that name.
export default function NotFound() {
  return (
    <>
      <PixelMarginArt side="left" layout="listing" />
      <PixelMarginArt side="right" layout="listing" />
      <main className="home-page appState">
        <EmptyState
          title="This page doesn't exist"
          description="The link may be old: listings now live at /listings, and each one has its own page at /l/<name>."
          action={<a className="ui-button ui-button--secondary" href="/listings">Browse listings</a>}
        />
      </main>
    </>
  );
}
