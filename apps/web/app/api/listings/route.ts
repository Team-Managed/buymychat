import { getSql, handleListings } from "@buymychat/agents";
import { reply } from "@/lib/api";

// Free: published listings, titles only. ?project=<ens name> narrows to one project, ?owner=<ens name> to one
// creator, and ?q=<text> searches node titles, best match first.
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const filters = { project: params.get("project") ?? undefined, owner: params.get("owner") ?? undefined, q: params.get("q") ?? undefined };
  return reply(await handleListings(getSql(), filters), { cache: true });
}
