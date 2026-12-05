export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Browser-safe JSON transport used by Node and browser clients. */
export async function postToApi<T>(apiUrl: string, route: string, body: unknown, fetchFn: typeof fetch = fetch): Promise<T> {
  const response = await fetchFn(`${apiUrl}${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const reply = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw new ApiError(response.status, `${route} returned HTTP ${response.status}: ${reply.error ?? "no details"}`);
  }
  return reply;
}
