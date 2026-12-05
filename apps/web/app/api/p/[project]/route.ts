import { getSql, handleProject } from "@buymychat/agents";
import { reply } from "@/lib/api";

// Free: everything published for one project, by every creator who built it.
export async function GET(_request: Request, context: { params: Promise<{ project: string }> }): Promise<Response> {
  return reply(await handleProject(getSql(), (await context.params).project), { cache: true });
}
