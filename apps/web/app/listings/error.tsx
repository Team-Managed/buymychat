"use client";

import { EmptyState } from "@/components/ui/utility";
import styles from "./listing.module.css";
import "../home-palette.css";

// Shown when the store doesn't answer. It blinks now and then, so trying again usually works.
export default function ListingsError({ reset }: { reset: () => void }) {
  return (
    <main className={`home-page ${styles.page}`}>
      <EmptyState
        title="Listings didn't load"
        description="Our store didn't answer in time. Try again in a moment."
        action={<button type="button" className="ui-button ui-button--secondary" onClick={reset}>Try again</button>}
      />
    </main>
  );
}
