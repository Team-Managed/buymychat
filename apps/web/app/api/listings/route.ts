import { getSql, handleListings } from "@buymychat/agents";
import { reply } from "@/lib/api";

// Free: published listings, titles only. ?project=<ens name> narrows to one project.
export async function GET(request: Request): Promise<Response> {
  return reply(await handleListings(getSql(), new URL(request.url).searchParams.get("project") ?? undefined), { cache: true });
}
