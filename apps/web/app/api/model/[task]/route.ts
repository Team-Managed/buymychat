import { capsFromEnv, getSql, handleModelCall } from "@buymychat/agents";
import { readJson, reply, verify } from "@/lib/api";

// One batch and one model call per request, well inside the function limit.
export const maxDuration = 300;

export async function POST(request: Request, context: { params: Promise<{ task: string }> }): Promise<Response> {
  const { task } = await context.params;
  return reply(
    await handleModelCall(task, await readJson(request), {
      sql: getSql(),
      verify,
      caps: capsFromEnv(),
      openAi: { apiKey: process.env.OPENAI_API_KEY ?? "" },
    }),
  );
}
