import { MIRROR_URL, type FetchFn } from "../src/pocket.ts";

/** A stand-in mirror node: account lookups by ID or EVM address, and crypto allowances. */
export function stubMirror(accounts: Record<string, { id: string; tinybars: number }>, allowances: Record<string, number> = {}): FetchFn {
  return (async (url: string) => {
    const route = url.replace(MIRROR_URL, "");
    const allowance = route.match(/^\/accounts\/([^/]+)\/allowances\/crypto\?spender\.id=(.+)$/);
    if (allowance) {
      const amount = allowances[`${allowance[1]}>${allowance[2]}`];
      return Response.json({ allowances: amount === undefined ? [] : [{ amount }] });
    }
    const account = accounts[route.replace("/accounts/", "").toLowerCase()];
    return account ? Response.json({ account: account.id, balance: { balance: account.tinybars } }) : new Response("{}", { status: 404 });
  }) as FetchFn;
}
