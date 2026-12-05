// The one server-side GitHub read (Agent context 7.12, "Rich links and logos"): a fixed host, strict owner/repo
// validation, cached for an hour, a 3 s timeout, and null on any failure so callers fall back to a plain link.

export type GithubRef = { owner: string; repo: string; url: string };
export type RepoCard = GithubRef & { description: string | null; stars: number; language: string | null; pushedAt: string | null };

const GITHUB = /^(?:https:\/\/(?:www\.)?github\.com\/)?([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/;

/** `https://github.com/<owner>/<repo>` or `owner/repo` (the com.github record, 7.8), or null. */
export function parseGithub(raw: string | null | undefined): GithubRef | null {
  const match = GITHUB.exec(raw?.trim() ?? "");
  if (!match) return null;
  const [, owner, repo] = match as unknown as [string, string, string];
  if (repo === "." || repo === "..") return null;
  return { owner, repo, url: `https://github.com/${owner}/${repo}` };
}

/** A repo's description, stars, language and last push from api.github.com, or null. */
export async function getRepoCard(ownerRepo: string): Promise<RepoCard | null> {
  const ref = parseGithub(ownerRepo);
  if (!ref) return null;
  try {
    const response = await fetch(`https://api.github.com/repos/${ref.owner}/${ref.repo}`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "buymychat" },
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as Record<string, unknown>;
    const textOrNull = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
    const stars = Number(body.stargazers_count);
    return {
      ...ref,
      description: textOrNull(body.description),
      stars: Number.isFinite(stars) ? stars : 0,
      language: textOrNull(body.language),
      pushedAt: textOrNull(body.pushed_at),
    };
  } catch {
    return null;
  }
}
