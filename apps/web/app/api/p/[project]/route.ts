import { getSql, handleProject } from "@buymychat/agents";
import { isMember, reply } from "@/lib/api";

// Free: everything published for one project, by its current members (Agent context 6).
export async function GET(_request: Request, context: { params: Promise<{ project: string }> }): Promise<Response> {
  return reply(await handleProject(getSql(), (await context.params).project, isMember), { cache: true });
}
