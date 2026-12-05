export function GET(): Response {
  return Response.json({ ok: true }, { headers: { "Access-Control-Allow-Origin": "*" } });
}
