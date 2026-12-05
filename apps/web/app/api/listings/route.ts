import { getSql, listListings, respond } from "@buymychat/agents";
import { reply } from "@/lib/api";

// Free: published listings, titles only. ?project=<ens name> narrows to one project.
export async function GET(request: Request): Promise<Response> {
  const project = new URL(request.url).searchParams.get("project") ?? undefined;
  return reply(await respond("listings", async () => ({ listings: await listListings(getSql(), project ? { project } : {}) })));
}
