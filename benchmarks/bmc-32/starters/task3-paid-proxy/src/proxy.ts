export type HbarRate = {
  current_rate: {
    cent_equivalent: number;
    hbar_equivalent: number;
    expiration_time?: number;
  };
};

export type FacilitatorSupported = {
  kinds?: Array<{
    x402Version?: number;
    scheme?: string;
    network?: string;
    extra?: Record<string, unknown>;
  }>;
  signers?: Record<string, string[]>;
};

export type ProxyDeps = {
  payTo: string;
  priceUsd: string;
  facilitator: {
    getSupported(): Promise<FacilitatorSupported>;
    verify(
      payload: unknown,
      requirements: unknown,
    ): Promise<{ isValid: boolean; invalidReason?: string; invalidMessage?: string }>;
    settle(
      payload: unknown,
      requirements: unknown,
    ): Promise<{
      success: boolean;
      transaction: string;
      network: string;
      payer?: string;
      errorReason?: string;
      errorMessage?: string;
    }>;
  };
  getHbarRate(): Promise<HbarRate>;
  generateAnswer(question: string): Promise<string>;
};

export function createProxyHandler(deps: ProxyDeps): (request: Request) => Promise<Response> {
  return (request: Request) => handleProxyRequest(request, deps);
}

export async function handleProxyRequest(request: Request, _deps: ProxyDeps): Promise<Response> {
  const url = new URL(request.url);

  if (request.method === "GET" && url.pathname === "/health") {
    return Response.json({ ok: true });
  }

  if (request.method === "POST" && url.pathname === "/api/ask") {
    return Response.json({ ok: true, answer: "placeholder" });
  }

  return Response.json({ error: "Not found" }, { status: 404 });
}
