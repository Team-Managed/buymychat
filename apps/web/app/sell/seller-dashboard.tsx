"use client";

import { useEffect, useState } from "react";
import { readBrowserDevice, type BrowserDevice } from "@buymychat/wallet/browser";
import { EmptyState } from "@/components/ui/utility";
import WalletPanel, { WALLET_CHANGED } from "@/components/WalletPanel";
import { checkBrowserConnection } from "@/lib/browser-wallet";
import SellWorkbench from "./sell-workbench";
import MyListings from "./my-listings";
import SetupSteps from "./setup-steps";
import MembersBox from "./members-box";
import styles from "./seller-dashboard.module.css";

/** True when this browser is connected to a seller name: the wallet panel's onboarding is done (BMC-43). */
function isConnected(device: BrowserDevice | null): device is BrowserDevice & { name: string } {
  return Boolean(device?.name && device.approval && device.approval.expiresAt > Math.floor(Date.now() / 1000));
}

/** /sell, the one seller page: set up, sell (import, review, publish) and my listings (Agent context §7.12). */
export default function SellerDashboard() {
  const [device, setDevice] = useState<BrowserDevice | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [showWallet, setShowWallet] = useState(false);

  useEffect(() => {
    let active = true;
    async function refresh() {
      const stored = await readBrowserDevice().catch(() => null);
      // A browser connected without a name picks up the name its wallet claimed in any client (BMC-90).
      const saved = stored?.approval && !stored.name ? ((await checkBrowserConnection(stored).catch(() => null))?.device ?? stored) : stored;
      if (!active) return;
      setDevice(saved);
      setLoaded(true);
    }
    void refresh();
    // The header's wallet button can connect this browser too; pick that up without a reload.
    window.addEventListener(WALLET_CHANGED, refresh);
    return () => {
      active = false;
      window.removeEventListener(WALLET_CHANGED, refresh);
    };
  }, []);

  const connected = isConnected(device);
  const seller = connected ? device.name : "";

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Sell</p>
          <h1>Sell what your<br /><em>chats figured out.</em></h1>
          <p className={styles.lede}>Import your coding-agent chats, check what gets removed, approve what we found, and publish it under your &lt;label&gt;.buymychat.eth name. Your files stay in this browser.</p>
        </div>
        <nav className={styles.sectionNav} aria-label="On this page">
          <a href="#setup">Set up</a>
          <a href="#sell">Sell</a>
          <a href="#my-listings">My listings</a>
        </nav>
      </header>

      <section id="setup" className={styles.part} aria-labelledby="setup-title">
        <div className={styles.partHead}><p className={styles.eyebrow}>01</p><h2 id="setup-title">Set up</h2></div>
        {!loaded ? <p className={styles.loading} role="status">Checking this browser…</p> : (
          <SetupSteps device={device} connected={connected} onOpenWallet={() => setShowWallet(true)} />
        )}
      </section>

      <section id="sell" className={styles.part} aria-labelledby="sell-title">
        <div className={styles.partHead}><p className={styles.eyebrow}>02</p><h2 id="sell-title">Sell</h2></div>
        {connected ? <SellWorkbench seller={seller} device={device} /> : (
          <EmptyState title="Set up first" description="Selling needs your <label>.buymychat.eth name and this browser connected, so the model calls and the publish can be signed here." />
        )}
      </section>

      <section id="my-listings" className={styles.part} aria-labelledby="listings-title">
        <div className={styles.partHead}><p className={styles.eyebrow}>03</p><h2 id="listings-title">My listings</h2></div>
        {connected ? <><MyListings seller={seller} device={device} /><MembersBox seller={seller} /></> : (
          <EmptyState title="Your listings show here" description="After you set up, this lists your listings, their prices and their sales." />
        )}
      </section>

      {showWallet ? <WalletPanel purpose="sell" onClose={() => setShowWallet(false)} onReady={() => setShowWallet(false)} /> : null}
    </main>
  );
}
