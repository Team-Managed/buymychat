import { getSql, handlePublishChat } from "@buymychat/agents";
import { readJson, reply, verify } from "@/lib/api";

// One approved chat for a listing's Chats (Agent context 7.14): an ENS lookup, a few reads and one transaction.
export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  return reply(await handlePublishChat(await readJson(request), { sql: getSql(), verify }));
}
