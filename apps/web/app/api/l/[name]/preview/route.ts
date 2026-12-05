import { getPreview, getSql, HttpError, respond } from "@buymychat/agents";
import { reply } from "@/lib/api";

// Free: one listing's node titles and edges, never bodies (Agent context 7.13).
export async function GET(_request: Request, context: { params: Promise<{ name: string }> }): Promise<Response> {
  const { name } = await context.params;
  return reply(
    await respond("preview", async () => {
      const preview = await getPreview(getSql(), name.toLowerCase());
      if (!preview) throw new HttpError(404, `${name} is not published`);
      return preview;
    }),
  );
}
