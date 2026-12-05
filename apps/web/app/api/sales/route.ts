import { getSql, handleSales, sellerParam } from "@buymychat/agents";
import { reply } from "@/lib/api";

// Free: settled sales with HashScan links, newest first, 50 a page. ?listing=, ?seller= (a seller's sales),
// ?buyer=<wallet> (a wallet's purchases from all its devices, BMC-76) and ?payer= (one pocket's payments) narrow it;
// ?before=<next> fetches the next page. ?owner= is another name for ?seller=.
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const get = (key: string) => params.get(key) ?? undefined;
  return reply(await handleSales(getSql(), { listing: get("listing"), seller: sellerParam(params), payer: get("payer"), buyer: get("buyer"), before: get("before") }), { cache: true });
}
