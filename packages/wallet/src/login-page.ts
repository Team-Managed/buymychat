// The page vault login serves on 127.0.0.1 (BMC-54). Everything wallet-side happens in MetaMask; the page only
// relays results to this local process. Order matters: switch to Hedera testnet before connecting, or MetaMask
// refuses the first transaction with 4100 (BMC-53 popup test). Gas is left to MetaMask's estimate.

export type LoginPageConfig = {
  /** null connects the device with no name (BMC-90): it can buy, and sells once the wallet has a name. */
  name: string | null;
  /** Claim the name first (BMC-59). */
  claim: boolean;
  device: string;
  code: string;
  fundHbar: number;
  minFundHbar: number;
  typedData: unknown;
};

export function loginPage(config: LoginPageConfig): string {
  // Escape "<" so a name can never close the script tag.
  const json = JSON.stringify(config).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Approve Device</title>
<style>
  :root { --bg:#fafaf7; --fg:#1d1d1b; --muted:#6b6b66; --ok:#1f7a3a; --bad:#b3261e; --line:#e4e3dc; --btn:#1d1d1b; --btnfg:#fff; }
  @media (prefers-color-scheme: dark) { :root { --bg:#151513; --fg:#ecebe6; --muted:#a3a29b; --ok:#6fd08c; --bad:#ff8a80; --line:#2c2b27; --btn:#ecebe6; --btnfg:#151513; } }
  body { margin:0; background:var(--bg); color:var(--fg); font:15px/1.5 system-ui, sans-serif; }
  main { max-width:640px; margin:0 auto; padding:24px 16px 64px; }
  h1 { font-size:22px; margin:0 0 4px; } p { margin:0 0 12px; } .muted { color:var(--muted); }
  code, .mono { font:13px/1.4 ui-monospace, monospace; word-break:break-all; }
  .code { font:600 22px ui-monospace, monospace; letter-spacing:.15em; }
  ol { padding-left:20px; } li { margin:0 0 14px; padding-bottom:14px; border-bottom:1px solid var(--line); }
  button { background:var(--btn); color:var(--btnfg); border:0; border-radius:6px; padding:7px 12px; font:inherit; cursor:pointer; margin-top:6px; }
  button.link { background:none; color:var(--fg); text-decoration:underline; padding:7px 4px; }
  button:disabled { opacity:.4; cursor:default; }
  input { font:inherit; width:6em; padding:4px 6px; border:1px solid var(--line); border-radius:4px; background:transparent; color:inherit; }
  .out { display:block; margin-top:6px; white-space:pre-wrap; } .ok { color:var(--ok); } .bad { color:var(--bad); }
  a { color:inherit; }
</style>
</head>
<body>
<main>
  <h1>Allow this device?</h1>
  <p class="muted" id="intro-named">BuyMyChat on this computer (the CLI or an MCP) wants to publish and pay for <b id="name"></b>. Hedera testnet only.</p>
  <p class="muted" id="intro-unnamed" hidden>BuyMyChat on this computer (the CLI or an MCP) wants to pay for your wallet from its own small pocket. Selling also needs a name: if your wallet has one, the device uses it, and you can claim one for free later. Hedera testnet only.</p>
  <p>Check that your terminal or agent shows this code: <span class="code" id="code"></span></p>
  <p class="muted">Device <span class="mono" id="device"></span></p>
  <ol>
    <li>Connect MetaMask on Hedera testnet.<br><button id="connect">Connect</button><span class="out" id="connect-out"></span></li>
    <li id="claim-step">Claim <b id="claim-name"></b> for free. MetaMask asks you to sign; there's no fee. Its ETH address is set to the account you sign with and locked: nobody can change it, and every sale you make pays it.<br><button id="claim" disabled>Claim</button><span class="out" id="claim-out"></span></li>
    <li>Approve the device. MetaMask asks you to sign a message; there's no fee.<br><button id="approve" disabled>Approve</button><span class="out" id="approve-out"></span></li>
    <li>Fund its pocket with <input id="fund" type="number" step="0.1"> HBAR, to buy from this device. It pays for itself from this, and you can take it back at any time. Selling needs no pocket.<br>
      <button id="send" disabled>Fund the pocket</button><button class="link" id="skip" disabled>It's already funded</button><button class="link" id="no-fund" disabled>Skip: I'm only selling</button><span class="out" id="fund-out"></span></li>
    <li>Optional: let the device top itself up by up to <input id="budget" type="number" step="0.1" value="1"> HBAR from your wallet. Each budget change costs about 1.5 testnet HBAR, so you can also just fund the pocket again later.<br>
      <button id="set-budget" disabled>Set a refill budget</button><span class="out" id="budget-out"></span></li>
    <li>Finish, and go back to your terminal.<br><button id="finish" disabled>Finish</button><span class="out" id="finish-out"></span></li>
  </ol>
</main>
<script>
const config = ${json};
const eth = window.ethereum;
let me = null;
const $ = (id) => document.getElementById(id);
$("name").textContent = config.name || "";
$("claim-name").textContent = config.name || "";
$("intro-named").hidden = !config.name;
$("intro-unnamed").hidden = Boolean(config.name);
$("claim-step").hidden = !config.claim;
$("code").textContent = config.code;
$("device").textContent = config.device;
$("fund").value = config.fundHbar;
$("fund").min = config.minFundHbar;
const post = async (path, body) => {
  const r = await fetch(location.pathname + "/" + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j;
};
const wei = (hbar) => "0x" + (BigInt(Math.round(hbar * 1e8)) * 10n ** 10n).toString(16);
// Hedera's gas price is fixed. Offering exactly it, with no tip, stops MetaMask from reserving about twice the fee up
// front, which fails the relay's balance check for a wallet holding a few HBAR. The gas limit is still MetaMask's estimate.
// The gas limit is the relay's own estimate: MetaMask pads its estimates, and MetaMask must hold value + gas limit x fee
// up front, so a padded limit fails the balance check too.
const fees = async (tx) => ({
  gas: await eth.request({ method: "eth_estimateGas", params: [{ from: me, ...tx }] }),
  maxFeePerGas: await eth.request({ method: "eth_gasPrice" }),
  maxPriorityFeePerGas: "0x0",
});
async function receipt(hash) {
  for (let i = 0; i < 40; i++) {
    const r = await eth.request({ method: "eth_getTransactionReceipt", params: [hash] });
    if (r) return r;
    await new Promise((s) => setTimeout(s, 3000));
  }
  throw new Error("No receipt after 2 minutes. Check MetaMask's activity tab.");
}
function step(button, out, run, next) {
  $(button).onclick = async () => {
    $(button).disabled = true; $(out).className = "out"; $(out).textContent = "Working…";
    try { $(out).innerHTML = await run(); $(out).className = "out ok"; next.forEach((id) => { $(id).disabled = false; }); }
    catch (e) {
      $(out).className = "out bad";
      // MetaMask hides the relay's reason behind "HTTP client error"; show whatever detail it kept.
      $(out).textContent = (e.message || String(e)) + (e.code ? " (code " + e.code + ")" : "") + (e.data ? " " + JSON.stringify(e.data) : "");
      console.error("BuyMyChat login step failed", e);
      $(button).disabled = false;
    }
  };
}
step("connect", "connect-out", async () => {
  if (!eth) throw new Error("MetaMask isn't installed in this browser.");
  try { await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x128" }] }); }
  catch (e) {
    if (e.code !== 4902) throw e;
    await eth.request({ method: "wallet_addEthereumChain", params: [{ chainId: "0x128", chainName: "Hedera Testnet", nativeCurrency: { name: "HBAR", symbol: "HBAR", decimals: 18 }, rpcUrls: ["https://testnet.hashio.io/api"], blockExplorerUrls: ["https://hashscan.io/testnet"] }] });
  }
  await eth.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] }).catch(() => {});
  [me] = await eth.request({ method: "eth_requestAccounts" });
  return "Connected as <span class=mono>" + me + "</span>";
}, [config.claim ? "claim" : "approve"]);
step("claim", "claim-out", async () => {
  const { typedData } = await post("claim", { owner: me });
  const signature = await eth.request({ method: "eth_signTypedData_v4", params: [me, JSON.stringify(typedData)] });
  $("claim-out").textContent = "Registering your name on Sepolia (about 30 to 45 seconds)…";
  const r = await post("claim-signature", { signature });
  return "Claimed " + r.name + ".";
}, ["approve"]);
step("approve", "approve-out", async () => {
  const typedData = { ...config.typedData, message: { ...config.typedData.message, owner: me } };
  const signature = await eth.request({ method: "eth_signTypedData_v4", params: [me, JSON.stringify(typedData)] });
  const r = await post("approval", { owner: me, signature });
  return r.name ? "Approved for " + r.name + "." : "Approved. Your wallet has no name yet: buying works now, and selling needs one (claim it for free when you first sell).";
}, ["send", "skip", "no-fund"]);
async function setup() {
  const r = await post("funded");
  return "Pocket <a href='" + r.pocketUrl + "' target=_blank rel=noopener>" + r.pocket + "</a> is ready" +
    (r.recoveryUrl ? ", and you can always take its money back (<a href='" + r.recoveryUrl + "' target=_blank rel=noopener>recovery allowance</a>)." : ".");
}
step("send", "fund-out", async () => {
  const hbar = Number($("fund").value);
  if (!(hbar >= config.minFundHbar)) throw new Error("Fund at least " + config.minFundHbar + " HBAR: creating the pocket and its recovery allowance costs about that.");
  const hash = await eth.request({ method: "eth_sendTransaction", params: [{ from: me, to: config.device, value: wei(hbar), ...(await fees({ to: config.device, value: wei(hbar) })) }] });
  $("fund-out").textContent = "Waiting for the transfer, then setting up the pocket (about 30 seconds)…";
  const r = await receipt(hash);
  if (r.status !== "0x1") throw new Error("The transfer failed on-chain.");
  return setup();
}, ["finish", "set-budget"]);
step("skip", "fund-out", setup, ["finish", "set-budget"]);
step("no-fund", "fund-out", async () => "No pocket for now. Fund it later to buy from this device.", ["finish"]);
step("set-budget", "budget-out", async () => {
  const call = await post("budget", { hbar: Number($("budget").value) });
  const hash = await eth.request({ method: "eth_sendTransaction", params: [{ from: me, ...call, ...(await fees(call)) }] });
  $("budget-out").textContent = "Waiting for the transaction…";
  const r = await receipt(hash);
  if (r.status !== "0x1") throw new Error("Setting the budget failed on-chain.");
  return "Budget set. The device can refill itself by up to " + $("budget").value + " HBAR.";
}, []);
step("finish", "finish-out", async () => { await post("done"); return "Done. You can close this tab."; }, []);
</script>
</body>
</html>`;
}
