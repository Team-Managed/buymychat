import { EmptyState } from "@/components/ui/utility";
import styles from "./listing.module.css";
import "../home-palette.css";

// Shown while the server reads the store and each listing's ENS records (BMC-22).
export default function ListingsLoading() {
  return (
    <main className={`home-page ${styles.page}`}>
      <EmptyState title="Loading listings" description="Reading the published listings and their live prices from ENS." />
    </main>
  );
}
