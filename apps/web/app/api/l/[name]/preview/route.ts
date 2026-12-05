import { getSql, handlePreview } from "@buymychat/agents";
import { reply } from "@/lib/api";

// Free: one listing's node titles and edges, never bodies (Agent context 7.13).
export async function GET(_request: Request, context: { params: Promise<{ name: string }> }): Promise<Response> {
  return reply(await handlePreview(getSql(), (await context.params).name), { cache: true });
}
