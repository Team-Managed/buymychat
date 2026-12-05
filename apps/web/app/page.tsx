import { HeroPixelBridge } from "../components/HeroPixelBridge";
import { AgentLogosMarquee } from "../components/AgentLogosMarquee";
import { FeaturesIsometricBento } from "../components/FeaturesIsometricBento";
import { FeaturesBranchDiagram } from "../components/FeaturesBranchDiagram";
import "./home.css";
import "./home-palette.css";
import "./home-features.css";
import "./how-it-works.css";

export const revalidate = 45;

export default function HomePage() {
  return (
    <main className="home-page">
      <header className="home-nav wrap">
        <a className="home-brand" href="/" aria-label="BuyMyChat home">
          <img src="/brand/app-icon.svg" alt="" />
          <span>buymychat<span className="home-brand-dot">.</span></span>
        </a>
        <nav aria-label="Main navigation">
          <a href="#features">Features</a>
          <a href="#how-it-works">How it works</a>
          <a href="/market">Lineage tree</a>
          <a href="/market">Cloud store</a>
          <a href="/studio/graph">Studio Graph <span aria-hidden="true">↗</span></a>
        </nav>
      </header>

      <section className="hero">
        <div className="hero-stage">
          <HeroPixelBridge side="left" />
          <div className="hero-copy">
            <p className="hero-hook">Your best fixes are buried in the build chat.</p>
            <h1>Human expertise from<br /><AgentLogosMarquee /> sessions,<br /><em>ready for agents to use.</em></h1>
            <p className="hero-lede">Turn the decisions, dead ends, and fixes from your build chats into useful knowledge packs agents can discover and buy.</p>
            <div className="hero-actions">
              <a className="button button-primary" href="/studio/graph">Open Studio Graph <span aria-hidden="true">↗</span></a>
              <a className="button button-secondary" href="/market">Cloud store <span aria-hidden="true">→</span></a>
            </div>
          </div>
          <HeroPixelBridge side="right" />
        </div>
        <div className="hero-index"><span>01 / 04</span><span>Knowledge that compounds</span><span>↓</span></div>
      </section>

      <section className="creator-section" id="features">
        <div className="wrap features-branch-section">
          <div className="section-heading">
            <p className="eyebrow">Features</p>
            <h2>Your machine.<br /><em>Your call.</em></h2>
          </div>
          <FeaturesIsometricBento />
        </div>
      </section>

      <section className="section how-it-works-section" id="how-it-works">
        <div className="section-heading wrap">
          <p className="eyebrow">How it works</p>
          <h2>Your work becomes<br /><em>an agent’s head start.</em></h2>
        </div>
        <FeaturesBranchDiagram />
      </section>


      </main>
  );
}
