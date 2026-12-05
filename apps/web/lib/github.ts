// GitHub repo cards for listings and projects (Agent context §7.12, "Rich links and logos"). One function, used by
// GET /api/github and by server-rendered pages: a fixed host, a strict owner/repo check, a 1-hour cache and a 3 s timeout.

export type RepoCard = { repo: string; url: string; description: string | null; stars: number; language: string | null; pushedAt: string | null };

const REPO = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})$/;

/** "owner/repo" from "owner/repo" or a github.com URL, or null. The record stores https://github.com/<owner>/<repo>. */
export function parseGithubRepo(input: string): string | null {
  const value = input.trim().replace(/^https:\/\/(?:www\.)?github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
  const match = REPO.exec(value);
  return match && match[2] !== "." && match[2] !== ".." ? `${match[1]}/${match[2]}` : null;
}

export async function getRepoCard(ownerRepo: string): Promise<RepoCard | null> {
  const repo = parseGithubRepo(ownerRepo);
  if (!repo) return null;
  try {
    const response = await fetch(`https://api.github.com/repos/${repo}`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "buymychat" },
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(3000),
    } as RequestInit);
    if (!response.ok) return null;
    const body = await response.json() as { full_name?: string; html_url?: string; description?: string | null; stargazers_count?: number; language?: string | null; pushed_at?: string | null };
    return {
      repo: body.full_name ?? repo,
      url: `https://github.com/${body.full_name ?? repo}`,
      description: body.description ?? null,
      stars: body.stargazers_count ?? 0,
      language: body.language ?? null,
      pushedAt: body.pushed_at ?? null,
    };
  } catch {
    return null;
  }
}
