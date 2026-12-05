import { reply } from "@/lib/api";

// The broker's ENS url record points here (BMC-70), so an agent that resolved broker.buymychat.eth finds both endpoints.
export function GET(): Response {
  return reply(
    {
      status: 200,
      body: {
        ask: { path: "/api/broker/ask", method: "POST", payment: "x402" },
        ledger: { path: "/api/broker/ledger", method: "GET" },
      },
    },
    { cache: true },
  );
}
