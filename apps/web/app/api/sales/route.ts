import { getSql, handleSales } from "@buymychat/agents";
import { reply } from "@/lib/api";

// Free: settled sales with HashScan links, newest first, 50 a page. ?listing=, ?owner= (a creator's sales) and
// ?payer= (a buyer's purchases) narrow it; ?before=<next> fetches the next page.
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const get = (key: string) => params.get(key) ?? undefined;
  return reply(await handleSales(getSql(), { listing: get("listing"), owner: get("owner"), payer: get("payer"), before: get("before") }), { cache: true });
}
