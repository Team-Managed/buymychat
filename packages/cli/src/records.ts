// The links record on a listing or a project (Agent context §7.8): `eth.buymychat.links`, a JSON array of at most 5
// { label, url } with https URLs. BMC-60's writer checks and writes it; preview only reads it.

export type Link = { label: string; url: string };

/** Reads the links record defensively: anything that isn't a valid https link is skipped. */
export function parseLinks(record: string | null): Link[] {
  try {
    const value: unknown = JSON.parse(record ?? "[]");
    if (!Array.isArray(value)) return [];
    return value
      .filter((l): l is Link => typeof l?.label === "string" && typeof l?.url === "string" && l.label.length <= 40 && l.url.startsWith("https://"))
      .slice(0, 5);
  } catch {
    return [];
  }
}
