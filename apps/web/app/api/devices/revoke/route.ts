import { getSql, handleRevokeDevice } from "@buymychat/agents";
import { readJson, reply } from "@/lib/api";

// vault logout, or the owner, removes a device for good (BMC-54).
export async function POST(request: Request): Promise<Response> {
  return reply(await handleRevokeDevice(await readJson(request), { sql: getSql() }));
}
