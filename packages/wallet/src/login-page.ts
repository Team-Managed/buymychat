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

/** The brand mark, from apps/web/public/brand/favicon.svg. */
const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true"><g transform="translate(-9.6 -8.8) scale(1.6)" fill="none" stroke="#00AFB9" stroke-width="6" stroke-linecap="square"><path d="M12 14h14v14h14v14H26V28H12z"/><path d="M26 42h14" stroke="#F07167"/><path d="M12 14V9h14" stroke="#FDFCDC"/></g></svg>`;

export function loginPage(config: LoginPageConfig): string {
  // Escape "<" so a name can never close the script tag.
  const json = JSON.stringify(config).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Approve Device · BuyMyChat</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(LOGO)}">
<style>
  /* The web app's tokens (apps/web/app/globals.css), so this page looks like buymychat.vercel.app. */
  :root { color-scheme:dark; --bg:#040d11; --surface:#07161d; --raised:#0b212b; --fg:#FDFCDC; --muted:#c7c4ba; --line:#0f3a4a; --line-strong:#0081A7; --accent:#00AFB9; --accent-fg:#040d11; --peach:#FED9B7; --red:#F07167; --radius-sm:.4rem; --radius-md:.75rem; }
  * { box-sizing:border-box; }
  body { margin:0; min-height:100vh; background:radial-gradient(1200px 500px at 50% -200px, #0b212b 0%, var(--bg) 70%); color:var(--fg); font:16px/1.6 'Helvetica Neue', Helvetica, Arial, sans-serif; }
  main { max-width:680px; margin:0 auto; padding:32px 16px 64px; }
  .brand { display:flex; align-items:center; gap:10px; font-weight:700; letter-spacing:.01em; margin-bottom:28px; }
  .brand svg { width:28px; height:28px; }
  .eyebrow { color:var(--accent); font-size:12px; font-weight:700; letter-spacing:.12em; text-transform:uppercase; margin:0 0 6px; }
  h1 { font:400 36px/1.15 Georgia, 'Times New Roman', serif; margin:0 0 10px; }
  p { margin:0 0 12px; } .muted { color:var(--muted); }
  code, .mono { font:13px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; word-break:break-all; }
  .check { display:flex; flex-wrap:wrap; align-items:center; gap:8px 16px; margin:20px 0 24px; padding:14px 16px; border:1px solid var(--line); border-radius:var(--radius-md); background:var(--surface); }
  .code { font:700 24px ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing:.18em; color:var(--peach); }
  ol { list-style:none; padding:0; margin:0; counter-reset:step; display:grid; gap:12px; }
  li { counter-increment:step; position:relative; padding:18px 18px 18px 64px; border:1px solid var(--line); border-radius:var(--radius-md); background:var(--surface); box-shadow:0 1px 3px rgb(0 0 0 / 24%); }
  li::before { content:counter(step); position:absolute; left:18px; top:16px; width:30px; height:30px; display:grid; place-items:center; border:1px solid var(--line-strong); border-radius:999px; color:var(--accent); font-weight:700; font-size:14px; }
  li:has(.ok)::before { content:"✓"; background:var(--accent); border-color:var(--accent); color:var(--accent-fg); }
  .actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:12px; }
  button { min-height:40px; padding:0 16px; border:1px solid transparent; border-radius:var(--radius-sm); background:var(--accent); color:var(--accent-fg); font-family:inherit; font-size:14px; font-weight:650; line-height:1; cursor:pointer; transition:transform .15s ease, filter .15s ease; }
  button:hover:not(:disabled) { transform:translateY(-1px); filter:brightness(.94); }
  button.link { background:transparent; border-color:var(--line-strong); color:var(--fg); }
  button:disabled { opacity:.4; cursor:not-allowed; }
  input { font:inherit; width:6em; padding:4px 8px; margin:0 4px; border:1px solid var(--line-strong); border-radius:var(--radius-sm); background:var(--raised); color:var(--fg); }
  :focus-visible { outline:3px solid var(--fg); outline-offset:3px; }
  .out { display:block; margin-top:10px; white-space:pre-wrap; font-size:14px; color:var(--muted); } .out:empty { display:none; }
  .ok { color:var(--accent); } .bad { color:var(--red); }
  a { color:var(--accent); }
  footer { margin-top:28px; font-size:13px; color:var(--muted); }
</style>
</head>
<body>
<main>
  <div class="brand">${LOGO}<span>BuyMyChat</span></div>
  <p class="eyebrow">Connect a device</p>
  <h1>Allow this device?</h1>
  <p class="muted" id="intro-named">BuyMyChat on this computer (the CLI or an MCP) wants to publish and pay for <b id="name"></b>. Hedera testnet only.</p>
  <p class="muted" id="intro-unnamed" hidden>BuyMyChat on this computer (the CLI or an MCP) wants to pay for your wallet. Hedera testnet only.</p>
  <div class="check"><span>Check that your terminal or agent shows this code</span><span class="code" id="code"></span><span class="muted">Device <span class="mono" id="device"></span></span></div>
  <ol>
    <li>Connect MetaMask on Hedera testnet.<div class="actions"><button id="connect">Connect</button></div><span class="out" id="connect-out"></span></li>
    <li id="claim-step">Claim <b id="claim-name"></b> for free. MetaMask asks you to sign; there's no fee. Its ETH address is set to the account you sign with and locked: nobody can change it, and every sale you make pays it.<div class="actions"><button id="claim" disabled>Claim</button></div><span class="out" id="claim-out"></span></li>
    <li>Approve the device. MetaMask asks you to sign a message; there's no fee.<div class="actions"><button id="approve" disabled>Approve</button></div><span class="out" id="approve-out"></span></li>
    <li>Fund its pocket with <input id="fund" type="number" step="0.1"> HBAR, to buy. You can take it back at any time.
      <div class="actions"><button id="send" disabled>Fund the pocket</button><button class="link" id="skip" disabled>It's already funded</button><button class="link" id="no-fund" disabled>Skip: I'm only selling</button></div><span class="out" id="fund-out"></span></li>
    <li>Optional: let the device top itself up by up to <input id="budget" type="number" step="0.1" value="1"> HBAR from your wallet. Each budget change costs about 1.5 testnet HBAR, so you can also just fund the pocket again later.
      <div class="actions"><button class="link" id="set-budget" disabled>Set a refill budget</button></div><span class="out" id="budget-out"></span></li>
    <li>Finish, and go back to your terminal.<div class="actions"><button id="finish" disabled>Finish</button></div><span class="out" id="finish-out"></span></li>
  </ol>
  <footer>Everything is signed in MetaMask. No key is ever typed here.</footer>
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
  return r.name ? "Approved for " + r.name + "." : "Approved.";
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
