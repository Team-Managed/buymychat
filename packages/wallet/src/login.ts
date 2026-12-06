import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import http from "node:http";
import { createPublicClient, getAddress, http as rpc, isAddress, isAddressEqual, isHex, type Address } from "viem";
import { sepolia } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import { normalize } from "viem/ens";
import { approvalSigner, DEVICE_DOMAIN, DEVICE_TYPES, type DeviceApproval } from "./approval.ts";
import { claimName } from "./claim.ts";
import { loadOrCreateDevice, readDevice, retireDevice, saveDevice, type DeviceFile, type DeviceOptions } from "./device.ts";
import { HASHSCAN_URL, setupPocket, type FetchFn, type SetupOptions } from "./pocket.ts";
import { loginPage } from "./login-page.ts";
import { budgetCall } from "./owner-calls.ts";

// vault login (BMC-54, Agent context §7.15). The device asks its owner for approval in MetaMask, on a page this
// process serves on 127.0.0.1 until BMC-43's dashboard exists. The owner signs AuthorizeDevice and funds the
// pocket. The device registers the approval with our API, then grants the owner a recovery allowance as its
// first transaction. No wallet key is ever typed, pasted or written to .env.

export const APPROVAL_DAYS = 30;
/** Creating the pocket's recovery allowance costs about 1.1 testnet HBAR, so less than this leaves little to spend. */
export const MIN_FUND_HBAR = 2;
/** What the page offers to fund: an Ask (~1 HBAR) and a Pack (~5 HBAR) with room to spare, after the ~1 HBAR allowance. */
export const DEFAULT_FUND_HBAR = 10;

export type LoginOptions = SetupOptions & {
  /**
   * The ENS name this device will act for. Its ETH address record must be the MetaMask account that approves. Optional
   * (BMC-90): buying needs no name, and the API names the wallet's own name when it has one.
   */
  name?: string;
  /** Claim <claimLabel>.buymychat.eth for the approving wallet first (BMC-59), and act for that name. */
  claimLabel?: string;
  apiUrl: string;
  fundHbar?: number;
  openBrowser?: boolean;
  /** Resolves the name's ETH address. Defaults to ENS on Sepolia. */
  resolveName?: (name: string) => Promise<Address | null>;
  log?: (line: string) => void;
  /** Called once the page is up, with its link and the code it shows. */
  onUrl?: (url: string, code: string) => void;
  timeoutMs?: number;
};

/** name is null for a device with no name yet (it can buy, not sell); pocket is null when funding was skipped. */
export type LoginResult = { name: string | null; device: Address; owner: Address; pocket: string | null; recoveryTx: string | null };

export function ensResolver(rpcUrl = process.env.SEPOLIA_RPC_URL || undefined) {
  const client = createPublicClient({ chain: sepolia, transport: rpc(rpcUrl) });
  return (name: string) => client.getEnsAddress({ name: normalize(name) });
}

export function openInBrowser(url: string): void {
  const command = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
  spawn(command, [url], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

export async function readBody(request: http.IncomingMessage): Promise<Record<string, unknown>> {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 10_000) throw new Error("Request too large");
  }
  return body ? (JSON.parse(body) as Record<string, unknown>) : {};
}

class ApiRefused extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function postJson<T>(fetchFn: FetchFn, url: string, body: unknown, refusal: string): Promise<T> {
  const response = await fetchFn(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const reply = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new ApiRefused(response.status, `${refusal}: ${reply.error ?? `HTTP ${response.status}`}`);
  return reply;
}

/** The device removes itself (vault logout): it signs RevokeDevice, and our API refuses its key from then on. */
export async function revokeThisDevice(device: DeviceFile, apiUrl: string, fetchFn: FetchFn = fetch) {
  if (!device.approval) throw new Error("This device was never approved.");
  const revocation = { owner: device.approval.owner, device: device.address, signedAt: Math.floor(Date.now() / 1000) };
  const signature = await privateKeyToAccount(device.privateKey).signTypedData({
    domain: DEVICE_DOMAIN,
    types: DEVICE_TYPES,
    primaryType: "RevokeDevice",
    message: { ...revocation, signedAt: BigInt(revocation.signedAt) },
  });
  return postJson<{ device: Address; revokedAt: string }>(fetchFn, `${apiUrl}/api/devices/revoke`, { ...revocation, signature }, "The API refused to remove the device");
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The wallet's own <label>.buymychat.eth as the API knows it (BMC-90): re-sending a device's stored approval needs no
 * new signature, and the reply names the wallet's claimed name. Null when it has none or the API can't be reached.
 */
export async function walletName(approval: DeviceApproval, apiUrl: string, fetchFn: FetchFn = fetch): Promise<string | null> {
  const reply = await fetchFn(`${apiUrl.replace(/\/+$/, "")}/api/devices`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(approval),
    signal: AbortSignal.timeout(30_000),
  })
    .then((response) => (response.ok ? (response.json() as Promise<{ name?: unknown }>) : null))
    .catch(() => null);
  return typeof reply?.name === "string" ? reply.name : null;
}

/** A device connected without a name picks up its wallet's name once the wallet has one, claimed in any client. */
export async function pickUpName(apiUrl: string, options: DeviceOptions & { fetchFn?: FetchFn } = {}): Promise<DeviceFile | null> {
  const device = readDevice(options);
  if (!device?.approval || device.name) return device;
  const name = await walletName(device.approval, apiUrl, options.fetchFn);
  if (!name) return device;
  const named = { ...device, name };
  saveDevice(named, options);
  return named;
}

export function login(options: LoginOptions): Promise<LoginResult> {
  const given = options.claimLabel ? `${options.claimLabel}.buymychat.eth` : options.name;
  const name = given ? normalize(given) : null; // the API accepts only the normalized form
  const log = options.log ?? console.log;
  const resolveName = options.resolveName ?? ensResolver();
  const fetchFn: FetchFn = options.fetchFn ?? fetch;
  let device: DeviceFile = loadOrCreateDevice(options);
  // The token keeps other local pages and processes off this server; its start is the code the owner compares.
  const token = randomBytes(16).toString("hex");
  const code = token.slice(0, 6).toUpperCase();
  const expiresAt = Math.floor(Date.now() / 1000) + APPROVAL_DAYS * 86400;
  const typedData = {
    domain: DEVICE_DOMAIN,
    types: { EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }], AuthorizeDevice: DEVICE_TYPES.AuthorizeDevice },
    primaryType: "AuthorizeDevice",
    message: { owner: null, device: device.address, expiresAt: String(expiresAt) },
  };
  let recoveryTx: string | null = null;
  let fatal: Error | null = null; // ends the login: the page can't go on with this key
  // A claim takes two calls from the page: claim hands it the typed data, claim-signature brings MetaMask's signature back.
  let claiming: Promise<{ name: string; txHash: string }> | null = null;
  let signClaim: ((signature: `0x${string}`) => void) | null = null;

  const routes: Record<string, (body: Record<string, unknown>) => Promise<Record<string, unknown>>> = {
    claim: ({ owner }) => {
      const label = options.claimLabel;
      if (!label) throw new Error("This login doesn't claim a name.");
      if (typeof owner !== "string" || !isAddress(owner)) throw new Error("Expected { owner }");
      return new Promise((resolve, reject) => {
        const sign = (typedData: unknown) => {
          resolve({ typedData });
          return new Promise<`0x${string}`>((done) => (signClaim = done));
        };
        claiming = claimName({ apiUrl: options.apiUrl, label, owner: getAddress(owner), sign, fetchFn });
        claiming.catch(reject); // a failure before signing reaches the page; after it, claim-signature reports it
      });
    },
    "claim-signature": async ({ signature }) => {
      if (!claiming || !signClaim || !isHex(signature)) throw new Error("Claim the name first.");
      signClaim(signature);
      const claimed = await claiming;
      log(`Claimed ${claimed.name} (Sepolia transaction ${claimed.txHash}).`);
      // Approving the device checks the name's ETH address, so wait until ENS shows the new name. A failed read is "not yet":
      // the name is already registered, so the page must not report the claim as failed.
      for (let i = 0; i < 20 && !(await resolveName(claimed.name).catch(() => null)); i++) await sleep(3000);
      return claimed;
    },
    approval: async ({ owner, signature }) => {
      if (typeof owner !== "string" || !isAddress(owner) || !isHex(signature)) throw new Error("Expected { owner, signature }");
      const approval: DeviceApproval = { owner: getAddress(owner), device: device.address, expiresAt, signature };
      const signer = await approvalSigner(approval);
      if (!signer || !isAddressEqual(signer, approval.owner)) throw new Error("The signature doesn't match the connected account.");
      if (name) {
        const ensAddress = await resolveName(name);
        if (!ensAddress || !isAddressEqual(ensAddress, approval.owner)) {
          throw new Error(`${name}'s ETH address is ${ensAddress ?? "not set"}, but you approved as ${approval.owner}. Switch to that account in MetaMask, or log in with a name you control.`);
        }
      }
      let registered: { name?: string | null };
      try {
        registered = await postJson(fetchFn, `${options.apiUrl}/api/devices`, { ...approval, ...(name ? { name } : {}) }, "The API refused the approval");
      } catch (error) {
        if (!(error instanceof ApiRefused) || error.status !== 410) throw error;
        // The owner removed this device; its key is never accepted again. Set it aside so the next login makes a new one.
        retireDevice(options);
        fatal = new Error("This device key was removed by its owner. It has been set aside: run vault login again to make a new one.");
        throw fatal;
      }
      // Without a name, the API names the wallet's own when it has one; a device keeps its first owner, so its old name stays.
      const actsFor = name ?? registered.name ?? device.name;
      device = { ...device, ...(actsFor ? { name: actsFor } : {}), approval };
      saveDevice(device, options);
      log(`Approved by ${approval.owner}${actsFor ? ` for ${actsFor}` : ""}, until ${new Date(expiresAt * 1000).toISOString()}.`);
      return { ok: true, name: actsFor ?? null };
    },
    funded: async () => {
      log("Waiting for the pocket on Hedera…");
      const setup = await setupPocket(device, options);
      device = setup.device;
      recoveryTx = setup.recoveryTx ?? recoveryTx;
      log(`Pocket ${setup.pocket} is ready.${setup.recoveryTx ? ` Recovery allowance: ${HASHSCAN_URL}/transaction/${setup.recoveryTx}` : ""}`);
      return {
        pocket: setup.pocket,
        pocketUrl: `${HASHSCAN_URL}/account/${setup.pocket}`,
        recoveryUrl: setup.recoveryTx ? `${HASHSCAN_URL}/transaction/${setup.recoveryTx}` : null,
      };
    },
    budget: async ({ hbar }) => {
      if (!device.approval) throw new Error("Approve the device first.");
      if (typeof hbar !== "number" || !(hbar > 0) || hbar > 1000) throw new Error("Choose a budget between 0 and 1000 HBAR.");
      return budgetCall(device.approval.owner, device.address, hbar);
    },
    // Funding is optional (BMC-90): selling moves no money, so a seller may finish with no pocket.
    done: async () => {
      if (!device.approval) throw new Error("Approve the device first.");
      return { ok: true };
    },
  };

  return new Promise((resolve, reject) => {
    const server = http.createServer(async (request, response) => {
      const [, pathToken, route] = (request.url ?? "").split("?")[0]!.split("/");
      const send = (status: number, body: unknown, type = "application/json") => {
        response.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
        response.end(type === "application/json" ? JSON.stringify(body) : body);
      };
      if (pathToken !== token) return send(404, { error: "Not found" });
      try {
        if (request.method === "GET" && !route) {
          return send(200, loginPage({ name, claim: Boolean(options.claimLabel), device: device.address, code, fundHbar: options.fundHbar ?? DEFAULT_FUND_HBAR, minFundHbar: MIN_FUND_HBAR, typedData }), "text/html; charset=utf-8");
        }
        const handler = request.method === "POST" && route ? routes[route] : undefined;
        if (!handler) return send(404, { error: "Not found" });
        send(200, await handler(await readBody(request)));
        if (route === "done") finish();
      } catch (error) {
        send(400, { error: error instanceof Error ? error.message : "Unknown error" });
        if (fatal) finish(fatal);
      }
    });
    const timer = setTimeout(() => finish(new Error("Login timed out. Connect again.")), options.timeoutMs ?? 15 * 60_000);
    function finish(error?: Error) {
      clearTimeout(timer);
      server.close();
      if (error) return reject(error);
      resolve({ name: device.name ?? null, device: device.address, owner: device.approval!.owner, pocket: device.pocket ?? null, recoveryTx });
    }
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      const url = `http://127.0.0.1:${port}/${token}`;
      log(`Approve this device in MetaMask: ${url}\nThe page should show the code ${code}.`);
      options.onUrl?.(url, code);
      if (options.openBrowser !== false) openInBrowser(url);
    });
  });
}
