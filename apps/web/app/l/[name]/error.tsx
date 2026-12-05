"use client";

import { EmptyState } from "@/components/ui/utility";
import styles from "./listing-purchase.module.css";
import "../../home-palette.css";

// Shown when the store or ENS doesn't answer. Both blink now and then, so trying again usually works.
export default function ListingError({ reset }: { reset: () => void }) {
  return (
    <main className={`home-page ${styles.page}`}>
      <div className={styles.state}>
        <EmptyState
          title="This listing didn't load"
          description="Our store or ENS didn't answer in time. Nothing was charged. Try again in a moment."
          action={<button type="button" className="ui-button ui-button--secondary" onClick={reset}>Try again</button>}
        />
      </div>
    </main>
  );
}
