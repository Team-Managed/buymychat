export async function handleRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);

  if (request.method === "GET" && url.pathname === "/health") {
    return Response.json({ ok: true });
  }

  if (request.method === "GET" && url.pathname === "/api/premium") {
    return Response.json({ ok: true, data: "premium payload" });
  }

  return Response.json({ error: "Not found" }, { status: 404 });
}
