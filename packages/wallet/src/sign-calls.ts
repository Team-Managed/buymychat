import { randomBytes } from "node:crypto";
import http from "node:http";
import { isHex, type Address, type Hex } from "viem";
import { openInBrowser, readBody } from "./login.ts";

// The local signing page for the CLI and MCP (BMC-60). Writing ENS records needs the seller's wallet, so this
// process serves a page on 127.0.0.1 that asks MetaMask to send prebuilt Sepolia transactions, one at a time, the way
// vault login asks for an approval. MetaMask picks the fees (normal EIP-1559 on Sepolia). The page never sees a key.

export type SignCall = { to: Address; data: Hex };

export type SignCallsOptions = {
  /** What the page says these transactions do, such as "Price x402.alice.buymychat.eth". */
  title: string;
  calls: SignCall[];
  /** The account that must send them: the wallet that holds the seller's name. */
  wallet: Address;
  openBrowser?: boolean;
  /** Called once the page is up. The MCP returns this link to the user. */
  onUrl?: (url: string) => void;
  log?: (line: string) => void;
  timeoutMs?: number;
};

export const SEPOLIA_CHAIN_ID = "0xaa36a7";
export const ETHERSCAN_TX = "https://sepolia.etherscan.io/tx/";

/** Serves the page until every call is mined, and resolves with their hashes in order. */
export function signCalls(options: SignCallsOptions): Promise<Hex[]> {
  if (options.calls.length === 0) return Promise.resolve([]);
  const log = options.log ?? console.log;
  // The token keeps other local pages and processes off this server.
  const token = randomBytes(16).toString("hex");
  const hashes: Hex[] = [];
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (request, response) => {
      const [, pathToken, route] = (request.url ?? "").split("?")[0]!.split("/");
      const send = (status: number, body: unknown, type = "application/json") => {
        response.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
        response.end(type === "application/json" ? JSON.stringify(body) : body);
      };
      if (pathToken !== token) return send(404, { error: "Not found" });
      try {
        if (request.method === "GET" && !route) return send(200, signPage(options), "text/html; charset=utf-8");
        if (request.method !== "POST" || (route !== "sent" && route !== "done")) return send(404, { error: "Not found" });
        const { index, hash } = await readBody(request);
        if (route === "sent") {
          if (index !== hashes.length || !isHex(hash) || hash.length !== 66) throw new Error("Expected { index, hash } for the next transaction");
          hashes.push(hash);
          log(`Sent ${hashes.length}/${options.calls.length}: ${ETHERSCAN_TX}${hash}`);
          return send(200, { ok: true });
        }
        if (hashes.length !== options.calls.length) throw new Error("Send every transaction first.");
        send(200, { ok: true });
        finish();
      } catch (error) {
        send(400, { error: error instanceof Error ? error.message : "Unknown error" });
      }
    });
    const timer = setTimeout(() => finish(new Error("Nothing was signed in time. Run the command again.")), options.timeoutMs ?? 15 * 60_000);
    function finish(error?: Error) {
      clearTimeout(timer);
      server.close();
      if (error) reject(error);
      else resolve(hashes);
    }
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      const url = `http://127.0.0.1:${port}/${token}`;
      log(`Sign in MetaMask: ${url}`);
      options.onUrl?.(url);
      if (options.openBrowser !== false) openInBrowser(url);
    });
  });
}

export function signPage(options: Pick<SignCallsOptions, "title" | "calls" | "wallet">): string {
  // Escape "<" so a title can never close the script tag.
  const json = JSON.stringify({ title: options.title, calls: options.calls, wallet: options.wallet, chainId: SEPOLIA_CHAIN_ID, etherscan: ETHERSCAN_TX }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in MetaMask</title>
<style>
  :root { --bg:#fafaf7; --fg:#1d1d1b; --muted:#6b6b66; --ok:#1f7a3a; --bad:#b3261e; --btn:#1d1d1b; --btnfg:#fff; }
  @media (prefers-color-scheme: dark) { :root { --bg:#151513; --fg:#ecebe6; --muted:#a3a29b; --ok:#6fd08c; --bad:#ff8a80; --btn:#ecebe6; --btnfg:#151513; } }
  body { margin:0; background:var(--bg); color:var(--fg); font:15px/1.5 system-ui, sans-serif; }
  main { max-width:640px; margin:0 auto; padding:24px 16px 64px; }
  h1 { font-size:22px; margin:0 0 4px; } p { margin:0 0 12px; } .muted { color:var(--muted); }
  .mono { font:13px/1.4 ui-monospace, monospace; word-break:break-all; }
  button { background:var(--btn); color:var(--btnfg); border:0; border-radius:6px; padding:7px 12px; font:inherit; cursor:pointer; }
  button:disabled { opacity:.4; cursor:default; }
  .out { display:block; margin-top:10px; white-space:pre-wrap; } .ok { color:var(--ok); } .bad { color:var(--bad); }
  a { color:inherit; }
</style>
</head>
<body>
<main>
  <h1 id="title"></h1>
  <p class="muted">BuyMyChat on this computer (the CLI or an MCP) asks your wallet <span class="mono" id="wallet"></span> to send <b id="count"></b> Sepolia transaction(s) that write ENS records. MetaMask shows each one and its fee.</p>
  <button id="go">Sign in MetaMask</button>
  <span class="out" id="out"></span>
</main>
<script>
const config = ${json};
const eth = window.ethereum;
const $ = (id) => document.getElementById(id);
$("title").textContent = config.title;
$("wallet").textContent = config.wallet;
$("count").textContent = config.calls.length;
const post = async (path, body) => {
  const r = await fetch(location.pathname + "/" + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j;
};
async function receipt(hash) {
  for (let i = 0; i < 60; i++) {
    const r = await eth.request({ method: "eth_getTransactionReceipt", params: [hash] });
    if (r) return r;
    await new Promise((s) => setTimeout(s, 3000));
  }
  throw new Error("No receipt after 3 minutes. Check MetaMask's activity tab, then run the command again.");
}
let done = 0;
$("go").onclick = async () => {
  $("go").disabled = true; $("out").className = "out"; $("out").textContent = "Working…";
  try {
    if (!eth) throw new Error("MetaMask isn't installed in this browser.");
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: config.chainId }] });
    const [me] = await eth.request({ method: "eth_requestAccounts" });
    if (me.toLowerCase() !== config.wallet.toLowerCase()) throw new Error("Switch MetaMask to " + config.wallet + ", the wallet that holds the name. You're on " + me + ".");
    const lines = [];
    for (; done < config.calls.length; done++) {
      const call = config.calls[done];
      $("out").textContent = "Transaction " + (done + 1) + " of " + config.calls.length + ": confirm it in MetaMask…";
      const hash = await eth.request({ method: "eth_sendTransaction", params: [{ from: me, to: call.to, data: call.data }] });
      $("out").textContent = "Waiting for transaction " + (done + 1) + " on Sepolia…";
      const r = await receipt(hash);
      if (r.status !== "0x1") throw new Error("Transaction " + (done + 1) + " failed on-chain: " + config.etherscan + hash);
      await post("sent", { index: done, hash });
      lines.push("<a href='" + config.etherscan + hash + "' target=_blank rel=noopener>" + hash + "</a>");
    }
    await post("done");
    $("out").className = "out ok";
    $("out").innerHTML = "Done. You can close this tab.<br>" + lines.join("<br>");
  } catch (e) {
    $("out").className = "out bad";
    $("out").textContent = (e.message || String(e)) + (e.code ? " (code " + e.code + ")" : "");
    $("go").disabled = false;
  }
};
</script>
</body>
</html>`;
}
