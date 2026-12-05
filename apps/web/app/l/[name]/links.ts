// The parser for a listing's or project's eth.buymychat.links record (Agent context 7.8; com.github is in lib/github.ts).
// Sellers write it freely, so anything that doesn't match the contract is skipped rather than shown.

export type LinkCard = { label: string; url: string; host: string };

/** Up to 5 `{ label, url }` links: labels of 1 to 40 characters, https only, at most 1 KB in all. */
export function parseLinks(raw: string | null | undefined): LinkCard[] {
  if (!raw || raw.length > 1024) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const links: LinkCard[] = [];
  for (const item of value) {
    if (links.length === 5) break;
    const { label, url } = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    if (typeof label !== "string" || !label.trim() || label.trim().length > 40 || typeof url !== "string") continue;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      continue;
    }
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) continue;
    links.push({ label: label.trim(), url: parsed.href, host: parsed.hostname });
  }
  return links;
}
