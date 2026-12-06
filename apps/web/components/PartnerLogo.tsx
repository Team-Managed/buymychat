// The one shared logo component for the web app (Agent context §7.12, "Rich links and logos"): tech and partner logos,
// shown only where they carry meaning, never as a logo wall. Sources are the landing page's own (FeaturesIsometricBento):
// logo.dev with its public key, plus the agent icons it uses. Add a partner here when a page needs it.
const LOGO_DEV = (domain: string, darkBackground = false) =>
  `https://img.logo.dev/${domain}?token=pk_BZOhereATUe11DHE7ILvBg&format=${darkBackground ? "png" : "webp"}&retina=true${darkBackground ? "&theme=dark&trimpad=0" : ""}`;

const LOGOS = {
  metamask: { src: LOGO_DEV("metamask.io"), alt: "MetaMask" },
  ens: { src: LOGO_DEV("ens.domains"), alt: "ENS" },
  hedera: { src: "/brand/hedera-transparent.svg", alt: "Hedera" },
  x402: { src: "/brand/x402-mark.svg", alt: "x402" },
  blocky402: { src: LOGO_DEV("blocky402.com", true), alt: "Blocky402" },
  particle: { src: "/brand/particlecs-transparent.svg", alt: "ParticleCS" },
  bloxchain: { src: LOGO_DEV("bloxchain.app"), alt: "Bloxchain" },
  github: { src: LOGO_DEV("github.com"), alt: "GitHub" },
  claude: { src: "https://cdn.simpleicons.org/claudecode/D97757", alt: "Claude Code" },
  codex: { src: "https://appicons.co/assets/ai/ea434b96e758/svg/codex-color.svg", alt: "Codex" },
  antigravity: { src: "https://developers.google.com/static/focus/images/antigravity-icon_1440.png", alt: "Antigravity" },
} as const;

export type PartnerName = keyof typeof LOGOS;

/**
 * A shared partner logo with a fixed size, so it never shifts the layout. Pass decorative when text next to it already
 * names the partner, so screen readers don't read the name twice.
 */
export function PartnerLogo({ name, size = 16, decorative = false }: { name: PartnerName; size?: number; decorative?: boolean }) {
  const logo = LOGOS[name];
  const displaySize = Math.max(size, 16) * 2;
  return (
    <img
      className="partner-logo"
      src={logo.src}
      alt={decorative ? "" : logo.alt}
      width={displaySize}
      height={displaySize}
      loading="lazy"
      referrerPolicy="no-referrer"
      style={{ display: "inline-block", flex: "0 0 auto", width: displaySize, height: displaySize, verticalAlign: "-0.15em", borderRadius: 3, objectFit: "contain" }}
    />
  );
}
