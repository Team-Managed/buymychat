"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import WalletPanel, { formatHbar, WALLET_CHANGED } from "./WalletPanel";

/** The header button: this browser's pocket balance, or "Wallet" before onboarding. It opens the wallet panel. */
export default function WalletButton() {
  const [label, setLabel] = useState("Wallet");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const { readBrowserDevice, pocketStatusForDevice } = await import("@buymychat/wallet/browser");
        const device = await readBrowserDevice();
        if (!device?.approval) return active ? setLabel("Wallet") : undefined;
        const pocket = await pocketStatusForDevice(device.address);
        if (active) setLabel(pocket.pocket ? formatHbar(pocket.balanceHbar) : "Top up");
      } catch {
        // The label is a convenience; the panel itself reports errors.
      }
    }
    void refresh();
    window.addEventListener(WALLET_CHANGED, refresh);
    window.addEventListener("buymychat:sale-completed", refresh);
    return () => {
      active = false;
      window.removeEventListener(WALLET_CHANGED, refresh);
      window.removeEventListener("buymychat:sale-completed", refresh);
    };
  }, []);

  return (
    <>
      <button type="button" className="walletButton" onClick={() => setOpen(true)} aria-haspopup="dialog">{label}</button>
      {/* Portal: inside the header nav, the landing page's nav styles would restyle the panel. */}
      {open ? createPortal(<WalletPanel onClose={() => setOpen(false)} />, document.body) : null}
    </>
  );
}
