export const MIRROR_URL = "https://testnet.mirrornode.hedera.com/api/v1";
export const HASHSCAN_URL = "https://hashscan.io/testnet";
export const TINYBARS_PER_HBAR = 1e8;

export type FetchFn = typeof fetch;
export type MirrorOptions = { fetchFn?: FetchFn };

export async function mirrorGet<T>(path: string, fetchFn: FetchFn = fetch): Promise<T | null> {
  const response = await fetchFn(`${MIRROR_URL}${path}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`The mirror node returned HTTP ${response.status} for ${path}`);
  return (await response.json()) as T;
}

export async function accountOf(idOrAddress: string, { fetchFn }: MirrorOptions = {}) {
  const account = await mirrorGet<{ account: string; balance: { balance: number }; deleted?: boolean }>(
    `/accounts/${idOrAddress}`,
    fetchFn,
  );
  return account && !account.deleted
    ? { id: account.account, balanceHbar: account.balance.balance / TINYBARS_PER_HBAR }
    : null;
}
