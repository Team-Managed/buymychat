"use client";

import { EmptyState } from "@/components/ui/utility";
import "./home-palette.css";

// The site-wide error page (BMC-42): a friendly message and Try again, never the raw error.
export default function AppError({ reset }: { reset: () => void }) {
  return (
    <main className="home-page appState">
      <EmptyState
        title="Something went wrong"
        description="This page didn't load. Nothing was charged. Try again in a moment."
        action={<button type="button" className="ui-button ui-button--secondary" onClick={reset}>Try again</button>}
      />
    </main>
  );
}
