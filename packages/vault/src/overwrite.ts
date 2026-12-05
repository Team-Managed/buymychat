// Publishing replaces the whole listing with what this device's draft holds. Before publishing, every client (web,
// CLI, MCP) reads the listing's published node ids from the free preview and warns when the server holds nodes the
// draft lacks, for example nodes imported on another laptop (Agent context §6, BMC-63).

export type PublishedNode = { id: string; type: string; title: string };
export type OverwriteCheck = { published: boolean; missing: PublishedNode[] };

/** Published nodes the draft doesn't have: publishing the draft would delete them. */
export function nodesMissingFromDraft(published: PublishedNode[], draftIds: Iterable<string>): PublishedNode[] {
  const keep = new Set(draftIds);
  return published.filter((node) => !keep.has(node.id));
}

/** Reads the listing's free preview. A listing that isn't published yet (404) has nothing to overwrite. */
export async function checkOverwrite(
  apiUrl: string,
  listing: string,
  draftIds: Iterable<string>,
  fetchFn: typeof fetch = fetch,
): Promise<OverwriteCheck> {
  const response = await fetchFn(`${apiUrl.replace(/\/+$/, "")}/api/l/${encodeURIComponent(listing)}/preview`, { cache: "no-store" });
  if (response.status === 404) return { published: false, missing: [] };
  if (!response.ok) throw new Error(`Couldn't read what ${listing} holds now (HTTP ${response.status}), so the publish was stopped.`);
  const body = (await response.json()) as { nodes?: unknown };
  const nodes = Array.isArray(body.nodes)
    ? body.nodes.filter((n): n is PublishedNode => Boolean(n) && typeof (n as PublishedNode).id === "string")
    : [];
  return { published: true, missing: nodesMissingFromDraft(nodes, draftIds) };
}
