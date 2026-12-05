import { EmptyState } from "@/components/ui/utility";
import { EnsName } from "@/components/ui/ens-name";
import { PixelMarginArt } from "@/components/PixelMarginArt";
import styles from "./listing-purchase.module.css";
import "../../home-palette.css";

// The listing page's states without a listing to show: not found, not published yet, withdrawn (BMC-39).
export default function ListingState({ name, title, description }: { name?: string; title: string; description: string }) {
  return (
    <>
    <PixelMarginArt side="left" layout="listing" />
    <PixelMarginArt side="right" layout="listing" />
    <main className={`home-page ${styles.page}`}>
      <div className={styles.state}>
        <p className={styles.eyebrow}><a href="/listings">Listings</a><span aria-hidden="true">/</span> Listing</p>
        {name ? <p className={styles.name}><EnsName name={name} /></p> : null}
        <EmptyState title={title} description={description} action={<a className="ui-button ui-button--secondary" href="/listings">Browse listings</a>} />
      </div>
    </main>
    </>
  );
}
