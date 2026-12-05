import { HeroPixelBridge } from "./HeroPixelBridge";

export function SiteNav() {
  return (
    <header className="home-nav wrap sharedHomeNav">
        <a className="home-brand" href="/" aria-label="BuyMyChat home">
          <img src="/brand/app-icon.svg" alt="" />
          <span>buymychat<span className="home-brand-dot">.</span></span>
        </a>
        <nav aria-label="Main navigation">
          <a href="/#features">Features</a>
          <a href="/#how-it-works">How it works</a>
          <a href="/market">Cloud store</a>
          <a href="/buy">Buy</a>
          <a href="/sell">Sell</a>
        </nav>
    </header>
  );
}

export function SiteFooter() {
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
              <a href="/#features">Features</a>
              <a href="/#how-it-works">How it works</a>
              <a href="/sell">Sell</a>
              <a href="/market">Cloud store</a>
              <a href="/buy">Buy</a>
            </div>
          </div>
          <div className="footer-bottom">
            <span>© {new Date().getFullYear()} BuyMyChat · Built from our own project chats</span>
            <a href="/market">Explore Cloud store <span>↗</span></a>
          </div>
        </div>
        <HeroPixelBridge side="right" />
      </div>
    </footer>
  );
}
