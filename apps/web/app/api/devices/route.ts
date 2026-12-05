import { getSql, handleRegisterDevice } from "@buymychat/agents";
import { ens, readJson, reply } from "@/lib/api";

// vault login registers the approval the owner signed in MetaMask (BMC-54).
export async function POST(request: Request): Promise<Response> {
  return reply(await handleRegisterDevice(await readJson(request), { sql: getSql(), isController: ens }));
}
