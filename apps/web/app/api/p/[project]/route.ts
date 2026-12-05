import { getSql, HttpError, listListings, respond } from "@buymychat/agents";
import { reply } from "@/lib/api";

// Free: everything published for one project, by every creator who built it.
export async function GET(_request: Request, context: { params: Promise<{ project: string }> }): Promise<Response> {
  const { project } = await context.params;
  return reply(
    await respond("project", async () => {
      const listings = await listListings(getSql(), { project: project.toLowerCase() });
      if (listings.length === 0) throw new HttpError(404, `Nothing is published for ${project}`);
      return { project: project.toLowerCase(), creators: [...new Set(listings.map((l) => l.owner))], listings };
    }),
  );
}
