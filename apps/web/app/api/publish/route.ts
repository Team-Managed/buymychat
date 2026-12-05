import { getSql, handlePublish } from "@buymychat/agents";
import { readJson, reply, verify } from "@/lib/api";

// An ENS lookup and one transaction; anything slower is stuck.
export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  return reply(await handlePublish(await readJson(request), { sql: getSql(), verify }));
}
