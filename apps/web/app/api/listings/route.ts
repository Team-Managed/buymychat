import { getSql, handleListings, sellerParam } from "@buymychat/agents";
import { isCurrentMember, reply } from "@/lib/api";

// Free: published listings, titles only. ?project=<ens name> narrows to one project, ?seller=<ens name> to one
// seller (?owner= is another name for it), and ?q=<text> searches node titles, best match first. A project shows
// only its current members' listings.
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const filters = { project: params.get("project") ?? undefined, seller: sellerParam(params), q: params.get("q") ?? undefined };
  return reply(await handleListings(getSql(), filters, isCurrentMember), { cache: true });
}
