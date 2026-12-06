"use client";

import { useEffect, useState } from "react";
import type { BrowserDevice, BrowserPocketStatus } from "@buymychat/wallet/browser";
import { EnsName } from "@/components/ui/ens-name";
import { PartnerLogo, type PartnerName } from "@/components/PartnerLogo";
import { formatHbar } from "@/components/WalletPanel";
import { getEthereumProvider } from "@/lib/browser-wallet";
import { shortenAddress } from "@/lib/format-address";
import styles from "./seller-dashboard.module.css";

type Step = { key: string; logo: PartnerName; title: string; detail: string; done: boolean; optional?: boolean };

/** MetaMask's selected account on any chain, without a popup. */
async function walletAccount(): Promise<string | null> {
  try {
    const accounts = await getEthereumProvider().request({ method: "eth_accounts" }) as string[];
    return accounts[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Onboarding is the wallet panel's (BMC-43), the same steps in every client (Agent context §7.16). Selling needs a name
 * (BMC-90): this shows where the seller is and opens the panel; once the browser sells as a name it folds into one line.
 */
export default function SetupSteps({
  device,
  connected,
  onOpenWallet,
}: {
  device: BrowserDevice | null;
  connected: boolean;
  onOpenWallet: () => void;
}) {
  const [wallet, setWallet] = useState<string | null>(null);
  const [pocket, setPocket] = useState<BrowserPocketStatus | null>(null);

  useEffect(() => {
    let active = true;
    void walletAccount().then((account) => { if (active) setWallet(account); });
    const owner = device?.approval?.owner ?? device?.pocketOwner;
    if (device) {
      void import("@buymychat/wallet/browser")
        .then(({ pocketStatusForDevice }) => pocketStatusForDevice(device.address, owner))
        .then((status) => { if (active) setPocket(status); })
        .catch(() => { if (active) setPocket(null); });
    }
    return () => { active = false; };
  }, [device]);

  const browserConnected = Boolean(device?.approval && device.approval.expiresAt > Math.floor(Date.now() / 1000));
  const steps: Step[] = [
    { key: "wallet", logo: "metamask", title: "Connect MetaMask", detail: "Your wallet approves this browser and receives every sale.", done: Boolean(wallet || device?.approval) },
    { key: "device", logo: "metamask", title: "Connect this browser", detail: "One signature. After that, this browser signs model calls and the publish without popups.", done: browserConnected },
    { key: "name", logo: "ens", title: "Your ENS name", detail: "Needed to sell. Claim your free <label>.buymychat.eth, or use the one your wallet already has. Its address is locked to your wallet.", done: connected },
    { key: "topup", logo: "hedera", title: "Top up", detail: "Optional for selling. Buying from this browser pays from its pocket.", done: Boolean(pocket?.pocket && pocket.balanceHbar > 0), optional: true },
  ];

  if (connected && device?.name) {
    return (
      <div className={styles.readyStrip}>
        <span className={styles.readyMark} aria-hidden="true">✓</span>
        <div>
          <strong>Selling as <EnsName name={device.name} href={`/listings?seller=${encodeURIComponent(device.name)}`} /></strong>
          <small>
            <PartnerLogo name="ens" size={12} decorative /> Every sale is paid to {device.name} · {shortenAddress(device.approval?.owner)}
            {" · "}<PartnerLogo name="hedera" size={12} decorative /> {pocket?.pocket ? `pocket ${formatHbar(pocket.balanceHbar)}` : "pocket not topped up"}
          </small>
        </div>
        <button type="button" className={styles.buttonQuiet} onClick={onOpenWallet}>Open wallet</button>
      </div>
    );
  }

  const next = steps.find((step) => !step.done && !step.optional);
  return (
    <div className={styles.setupGrid}>
      <ol className={styles.identitySteps}>
        {steps.map((step, index) => (
          <li key={step.key} className={styles.identityRow}>
            <span className={step.done ? styles.rowIndexDone : styles.rowIndex}>{step.done ? "✓" : index + 1}</span>
            <div className={styles.rowCopy}>
              <h3><PartnerLogo name={step.logo} size={18} decorative /> {step.title}{step.optional ? <small> · optional</small> : null}</h3>
              <p>{step.detail}</p>
            </div>
          </li>
        ))}
      </ol>
      <aside className={styles.profileCard}>
        <p className={styles.eyebrow}>Next</p>
        <strong className={styles.profileName}>{next?.title ?? "Done"}</strong>
        <button type="button" className={styles.buttonPrimary} onClick={onOpenWallet}>
          {browserConnected ? "Get your name" : "Set up your wallet"} <span aria-hidden="true">→</span>
        </button>
        <p>Buying needs only MetaMask and this browser. Selling also needs your own name, in the web, the CLI and the MCP. Every sale of every listing is paid to it.</p>
      </aside>
    </div>
  );
}
