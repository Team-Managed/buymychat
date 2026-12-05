import { getSql, handlePublish } from "@buymychat/agents";
import { readJson, reply, verify } from "@/lib/api";

export async function POST(request: Request): Promise<Response> {
  return reply(await handlePublish(await readJson(request), { sql: getSql(), verify }));
}
