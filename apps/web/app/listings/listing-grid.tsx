"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { EnsName } from "@/components/ui/ens-name";
import { Price, SyntheticBadge } from "@/components/ui/domain";
import { EmptyState } from "@/components/ui/utility";
import { publicApiUrl } from "@/lib/public-api";
import styles from "./listing.module.css";

type ListingRecord = {
  description: string | null;
  askPrice: number | null;
  packPrice: number | null;
  tags: string[];
  project: string | null;
  synthetic: boolean;
  status: "loading" | "ready" | "unavailable";
};

type ListingCardData = { listing: string; owner: string; project: string; title: string | null; synthetic: boolean; nodeCount: number };

const recordKeys = {
  description: "description",
  askPrice: "eth.buymychat.price",
  packPrice: "eth.buymychat.pack_price",
  tags: "eth.buymychat.tags",
  project: "eth.buymychat.project",
  synthetic: "eth.buymychat.synthetic",
} as const;

function emptyRecord(): ListingRecord {
  return { description: null, askPrice: null, packPrice: null, tags: [], project: null, synthetic: false, status: "loading" };
}

function readPrice(value: string | null) {
  if (!value?.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

export default function ListingGrid({ initialListings, initialError }: { initialListings: ListingCardData[]; initialError: string }) {
  const [listings, setListings] = useState(initialListings);
  const [searchInput, setSearchInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [records, setRecords] = useState<Record<string, ListingRecord>>({});
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [visibleCount, setVisibleCount] = useState(12);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = searchInput.trim();
    if (query.length > 200) {
      setSearchError("Search is limited to 200 characters.");
      return;
    }
    setActiveQuery(query);
    setSearchError("");
    setVisibleCount(12);
    if (!query) {
      setListings(initialListings);
      return;
    }

    setSearching(true);
    try {
      const response = await fetch(publicApiUrl(`/api/listings?q=${encodeURIComponent(query)}`), { cache: "no-store" });
      if (!response.ok) throw new Error(`Search failed (HTTP ${response.status}).`);
      const body = await response.json() as { listings?: ListingCardData[] };
      if (!Array.isArray(body.listings)) throw new Error("The listings response is incomplete.");
      setListings(body.listings);
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : "Search is unavailable right now.");
      setListings([]);
    } finally {
      setSearching(false);
    }
  }

  const visibleListings = useMemo(() => listings.slice(0, visibleCount), [listings, visibleCount]);

  useEffect(() => {
    if (!visibleListings.length) return;
    let cancelled = false;

    async function loadEnsRecords() {
      try {
        const [{ createPublicClient, http }, { sepolia }, { normalize }] = await Promise.all([
          import("viem"),
          import("viem/chains"),
          import("viem/ens"),
        ]);
        const client = createPublicClient({ chain: sepolia, transport: http() });

        for (let start = 0; start < visibleListings.length; start += 4) {
          const batch = visibleListings.slice(start, start + 4);
          const values = await Promise.all(batch.map(async (listing) => {
            try {
              const name = normalize(listing.listing);
              const [description, askPrice, packPrice, tags, project, synthetic] = await Promise.all([
                client.getEnsText({ name, key: recordKeys.description }),
                client.getEnsText({ name, key: recordKeys.askPrice }),
                client.getEnsText({ name, key: recordKeys.packPrice }),
                client.getEnsText({ name, key: recordKeys.tags }),
                client.getEnsText({ name, key: recordKeys.project }),
                client.getEnsText({ name, key: recordKeys.synthetic }),
              ]);
              return [listing.listing, {
                description: description?.trim() || null,
                askPrice: readPrice(askPrice),
                packPrice: readPrice(packPrice),
                tags: (tags ?? "").split(",").map((tag) => tag.trim()).filter(Boolean),
                project: project?.trim() || null,
                synthetic: synthetic?.trim().toLowerCase() === "true",
                status: "ready",
              } satisfies ListingRecord] as const;
            } catch {
              return [listing.listing, { ...emptyRecord(), status: "unavailable" } satisfies ListingRecord] as const;
            }
          }));
          if (!cancelled) setRecords((current) => ({ ...current, ...Object.fromEntries(values) }));
        }
      } catch {
        if (!cancelled) {
          setRecords((current) => Object.fromEntries(visibleListings.map((listing) => [listing.listing, { ...emptyRecord(), status: "unavailable" }])));
        }
      }
    }

    void loadEnsRecords();
    return () => { cancelled = true; };
  }, [visibleListings]);

  return (
    <section className={styles.listingSection}>
      <form className={styles.searchForm} onSubmit={(event) => void search(event)} role="search">
        <label htmlFor="listing-search">Search listing titles</label>
        <div className={styles.searchRow}>
          <input id="listing-search" value={searchInput} maxLength={200} onChange={(event) => setSearchInput(event.target.value)} placeholder="Try a tool, fix, or decision" />
          <button type="submit" disabled={searching}>{searching ? "Searching…" : "Search"}</button>
          {activeQuery ? <button type="button" className={styles.clearButton} onClick={() => { setSearchInput(""); setActiveQuery(""); setListings(initialListings); setSearchError(""); }}>Clear</button> : null}
        </div>
        <p>Search matches published node titles only. Listing prices and labels are read live from ENS.</p>
      </form>

      {initialError ? <p className={styles.error} role="alert">{initialError}</p> : null}
      {searchError ? <p className={styles.error} role="alert">{searchError}</p> : null}
      {listings.length ? (
        <>
          <div className={styles.grid}>
            {visibleListings.map((listing) => {
              const record = records[listing.listing] ?? emptyRecord();
              return (
                <article className={styles.card} key={listing.listing}>
                  <div className={styles.cardTop}>
                    <span className={styles.nodeCount}>{listing.nodeCount} approved nodes</span>
                    {record.status === "ready" && record.synthetic ? <SyntheticBadge /> : null}
                  </div>
                  <h2><Link href={`/l/${encodeURIComponent(listing.listing)}`}>{listing.title || listing.listing}</Link></h2>
                  <EnsName name={listing.listing} />
                  <p className={styles.description}>{record.status === "loading" ? "Reading listing details from ENS…" : record.description || "No description is set for this listing."}</p>
                  <div className={styles.cardMeta}>
                    <span>Creator <b>{listing.owner}</b></span>
                    <span>Project <b>{record.project || listing.project || "—"}</b></span>
                  </div>
                  {record.tags.length ? <div className={styles.tags}>{record.tags.map((tag) => <span key={tag}>{tag}</span>)}</div> : null}
                  <div className={styles.prices}>
                    <span>Ask {record.askPrice === null ? <b>{record.status === "loading" ? "…" : "Unavailable"}</b> : <Price usd={record.askPrice} />}</span>
                    <span>Pack {record.packPrice === null ? <b>{record.status === "loading" ? "…" : "Unavailable"}</b> : <Price usd={record.packPrice} />}</span>
                  </div>
                  <Link className={styles.viewLink} href={`/l/${encodeURIComponent(listing.listing)}`}>Preview and buy <span aria-hidden="true">→</span></Link>
                </article>
              );
            })}
          </div>
          {visibleCount < listings.length ? <button className={styles.loadMore} onClick={() => setVisibleCount((count) => Math.min(count + 12, listings.length))}>Show more listings</button> : null}
        </>
      ) : (
        <EmptyState
          title={activeQuery ? "No matching listings" : "No published listings yet"}
          description={activeQuery ? "Try a different title or clear your search." : "Listings appear here after a creator publishes them. No sample listings are being shown."}
          action={activeQuery ? <button className={styles.clearButton} onClick={() => { setSearchInput(""); setActiveQuery(""); setListings(initialListings); }}>Clear search</button> : <Link className={styles.viewLink} href="/sell">Prepare a listing <span aria-hidden="true">↗</span></Link>}
        />
      )}
    </section>
  );
}
