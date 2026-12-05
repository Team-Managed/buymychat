import { getRepoCard, parseGithub } from "@/lib/github";

// Free: a public GitHub repo's card for the rich previews on /sell and listing pages. Only api.github.com is fetched.
export async function GET(request: Request): Promise<Response> {
  const ref = parseGithub(new URL(request.url).searchParams.get("repo"));
  const repo = ref && `${ref.owner}/${ref.repo}`;
  if (!repo) return Response.json({ error: "repo must be owner/repo" }, { status: 400 });
  const card = await getRepoCard(repo);
  if (!card) return Response.json({ error: `${repo} couldn't be read from GitHub` }, { status: 404 });
  return Response.json(card, { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=600" } });
}
