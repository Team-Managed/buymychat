# BuyMyChat web design

## Visual direction

BuyMyChat should feel like a clear, human readable transaction record for useful build knowledge. Use a black canvas, green tinted surfaces, precise ledger details and a restrained pixel or network motif. Use the dark, pixelated network reference as a visual cue for identity artwork. The latest color reference sets the current palette. Keep it centralized so the team can refine it.

Use Helvetica Neue as the primary UI face, with Helvetica and Arial fallbacks. Use Georgia for occasional display headlines. Use a system monospace stack for ENS names, transaction IDs, node IDs, prices and commands. Do not load remote fonts.

The landing page and its hero belong to the landing page issue. This kit previews components and tokens only.

## Tokens

Tokens live in app/globals.css as CSS custom properties. The default canvas is pure black, with near-black surfaces. Set data-theme=light on the root element to use the alternate light tokens. The mint, green and red values are reserved for brand and accents. Components should refer to semantic tokens rather than define colors themselves. Update the :root palette and the corresponding wordmark SVG colors together when the palette is finalized.

| Token | Reference value | Use |
| --- | --- | --- |
| --brand-red | #EF233C | Signal red |
| --mint-pale | #D5F2E3 | Pale mint |
| --mint | #73BA9B | Garden green |
| --forest | #003E1F | Deep green |
| --crimson | #D90429 | Crimson |
| --background | #000000 | Default canvas |
| --surface, --surface-raised | near-black | Cards and controls |
| --foreground, --muted, --subtle | theme dependent | Text hierarchy |
| --border, --border-strong | theme dependent | Dividers and outlines |
| --accent, --success, --warning, --danger | theme dependent | Interactive and status colors |
| --radius-sm, --radius-md, --radius-lg, --radius-pill | shared scale | Corners |
| --shadow-sm, --shadow-md | shared scale | Surface depth |
| --font-body, --font-display-family | font stacks | Type |

CSS custom properties in app/globals.css are the source of truth for the design tokens. Keep color contrast at WCAG AA, preserve visible focus rings, and respect reduced-motion preferences.

Use this text scale: 13px captions, 14px small text, 16px body text (`--text-body` in `app/globals.css`) and 18px lead text. Keep labels and metadata at 13px or larger; supporting copy should be at least 14px with a readable line height. Headings use responsive `clamp()` sizes from the same body family.

## Brand assets

public/brand/wordmark-dark.svg is for light surfaces. wordmark-light.svg is for dark surfaces. Use the wordmark in site navigation and footers; keep app-icon.svg for compact app-icon contexts. favicon.svg and app-icon.svg use the pixel path motif. Keep the mark legible and update its color values with the palette.

## Components

Shared components live in components/ui/.

| Component | Use |
| --- | --- |
| Button | Primary, secondary, quiet and destructive actions. Use one clear primary action per region. |
| Card | Group related content on a surface; avoid nesting cards without a reason. |
| Tabs | Switch between related views while keeping the page context. |
| Table | Compare ledger or listing records. Right-align numeric columns. |
| EnsName | Monospace name with copy control; link to its agent or listing when the destination is known. |
| TxLink | Short transaction ID linked to HashScan for the selected network. |
| Price | Tabular numeric price with unit always visible. |
| SyntheticBadge | Required anywhere demo or dummy data is shown. Never hide it. |
| NodeTypeChip | Pair a readable node label with a distinct symbol and semantic color. |
| CopyCommand | Copy an install or setup command; keep a visible selection fallback. |
| StatTile | Show a number with its source (ENS or HCS). |
| EmptyState | Explain what belongs in an empty region and offer a next step when useful. |

The local-only /kit page shows every component and the current palette tokens. Set BUYMYCHAT_LOCAL=1 before starting the web app to view it; otherwise it returns 404. Any sample marketplace data on it is labeled synthetic.
