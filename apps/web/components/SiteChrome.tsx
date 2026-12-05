import { HeroPixelBridge } from "./HeroPixelBridge";

export function SiteNav() {
  return (
    <header className="home-nav wrap sharedHomeNav">
        <a className="home-brand" href="/" aria-label="BuyMyChat home">
          <img src="/brand/app-icon.svg" alt="" />
          <span>buymychat<span className="home-brand-dot">.</span></span>
        </a>
        <nav aria-label="Main navigation">
          <a href="/listing">Listing</a>
          <a href="/sell">Sell</a>
        </nav>
    </header>
  );
}

export function SiteFooter() {
  const brokerAccountId = process.env.BROKER_ACCOUNT_ID || null;
  return (
    <footer className="home-footer sharedHomeFooter">
      <div className="footer-stage">
        <HeroPixelBridge side="left" />
        <div className="footer-center sharedFooterInner">
          <div className="footer-top">
            <div className="footer-brand-col">
              <a className="home-brand" href="/">
                <img src="/brand/app-icon.svg" alt="" />
              </a>
              <p>Turn expired coding-agent sessions into verifiable, forkable knowledge packs with upstream royalties.</p>
            </div>
            <div className="footer-col">
              <span className="footer-col-title">Product</span>
              <a href="/sell">Sell</a>
              <a href="/listing">Listing</a>
            </div>
            <div className="footer-col">
              <span className="footer-col-title">Ecosystem</span>
              <a href="https://github.com/Team-Managed/buymychat" target="_blank" rel="noreferrer">GitHub ↗</a>
              <a href="https://ethglobal.com/events/agenticmarkets" target="_blank" rel="noreferrer">ETHGlobal ↗</a>
              <a href="https://app.ens.domains/buymychat.eth" target="_blank" rel="noreferrer">buymychat.eth ↗</a>
              {brokerAccountId ? (
                <a href={`https://hashscan.io/testnet/account/${encodeURIComponent(brokerAccountId)}`} target="_blank" rel="noreferrer">
                  Broker on HashScan ↗
                </a>
              ) : null}
            </div>
          </div>
          <div className="footer-bottom">
            <span>© {new Date().getFullYear()} BuyMyChat · Built from our own project chats</span>
            <a href="/listing">Explore <span>↗</span></a>
          </div>
        </div>
        <HeroPixelBridge side="right" />
      </div>
    </footer>
  );
}
