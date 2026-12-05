// The optional repo and links records on a listing or a project (Agent context §7.8, Kunal Dec 6): `com.github` holds
// https://github.com/<owner>/<repo>, and `eth.buymychat.links` a JSON array of at most 5 { label, url } with https
// URLs, labels of at most 40 characters and at most 1 KB in all. BMC-60's writer puts them on ENS.

export type Link = { label: string; url: string };

/** `owner/repo` or a GitHub URL, as the record stores it. */
export function githubRecord(input: string): string {
  const match = /^(?:https:\/\/github\.com\/)?([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec(input.trim());
  if (!match) throw new Error(`--github takes owner/repo or https://github.com/owner/repo, not "${input}".`);
  return `https://github.com/${match[1]}/${match[2]}`;
}

/** Each `--link "Label=https://…"`, checked, as the record's JSON. */
export function linksRecord(inputs: string[]): string {
  if (inputs.length > 5) throw new Error("At most 5 --link options.");
  const links: Link[] = inputs.map((input) => {
    const at = input.indexOf("=");
    const label = input.slice(0, at).trim();
    const url = input.slice(at + 1).trim();
    if (at < 1 || !label || label.length > 40) throw new Error(`--link takes "Label=https://…" with a label of at most 40 characters, not "${input}".`);
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error(`--link ${label}: "${url}" isn't a URL.`);
    }
    if (parsed.protocol !== "https:") throw new Error(`--link ${label}: only https:// links.`);
    return { label, url: parsed.href };
  });
  const json = JSON.stringify(links);
  if (new TextEncoder().encode(json).length > 1024) throw new Error("The links come to more than 1 KB. Use fewer or shorter ones.");
  return json;
}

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
