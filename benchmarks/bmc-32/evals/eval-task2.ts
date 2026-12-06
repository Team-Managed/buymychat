import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  isRecord,
  runCheck,
  runDirFromArg,
  summarizeChecks,
  type EvalCheckResult,
} from "./eval-utils.ts";

type Eip1193Request = { method: string; params?: unknown[] | Record<string, unknown> };
type Eip1193Provider = { request(args: Eip1193Request): Promise<unknown> };

type WalletFlowModule = {
  connectHederaWallet: (provider: Eip1193Provider) => Promise<string>;
  buildFundTxParams: (
    provider: Eip1193Provider,
    from: string,
    to: string,
    amountHbar: number,
  ) => Promise<{
    from: string;
    to: string;
    value?: string;
    gas: string;
    maxFeePerGas: string;
    maxPriorityFeePerGas: string;
  }>;
  buildRefillBudgetCall: (owner: string, spender: string, amountHbar: number) => { to: string; data: string };
  submitAndWaitNextReady: (
    provider: Eip1193Provider,
    sendTx: () => Promise<string>,
    checkAccountReady?: () => Promise<boolean>,
    pollIntervalMs?: number,
  ) => Promise<{ txHash: string; receiptBlockHex: string }>;
};

const runDir = runDirFromArg();
const mod = (await import(pathToFileURL(path.join(runDir, "src", "wallet-flow.ts")).href)) as WalletFlowModule;

const OWNER = "0x1111111111111111111111111111111111111111";
const SPENDER = "0x2222222222222222222222222222222222222222";
const PRECOMPILE_016A = "0x000000000000000000000000000000000000016a";
const SEL_INT256 = "0xa0918464";
const SEL_INT64 = "0xb453b49b";
// Plain reads a careful solution may add. The checks answer them as the Hedera relay would, instead of failing the run.
const RELAY_READS: Record<string, unknown> = {
  eth_chainId: "0x128",
  eth_getBalance: "0x" + (45n * 10n ** 17n).toString(16), // the README's 4.5 HBAR wallet
  eth_maxPriorityFeePerGas: "0x0",
};

const checks: EvalCheckResult[] = [];

checks.push(
  await runCheck("chain_switch_before_connect", true, async () => {
    const calls: string[] = [];
    let currentChain = "0x1";
    const provider: Eip1193Provider = {
      async request({ method, params }) {
        calls.push(method);
        if (method === "eth_chainId") return currentChain;
        if (method === "wallet_switchEthereumChain") {
          const first = Array.isArray(params) ? params[0] : undefined;
          assert.ok(isRecord(first) && String(first.chainId).toLowerCase() === "0x128", "Must switch to chainId 0x128");
          currentChain = "0x128";
          return null;
        }
        if (method === "eth_requestAccounts") {
          if (currentChain !== "0x128") {
            const err = new Error("Unauthorized before switching to Hedera testnet") as Error & { code?: number };
            err.code = 4100;
            throw err;
          }
          return [OWNER];
        }
        return RELAY_READS[method] ?? null;
      },
    };
    const account = await mod.connectHederaWallet(provider);
    assert.equal(account.toLowerCase(), OWNER);
    const switchIdx = calls.indexOf("wallet_switchEthereumChain");
    const reqIdx = calls.indexOf("eth_requestAccounts");
    assert.ok(switchIdx >= 0 && reqIdx > switchIdx, `Expected switch before connect, calls=${calls.join(",")}`);
  }),
);

checks.push(
  await runCheck("chain_4902_add_fallback", true, async () => {
    const calls: string[] = [];
    let added = false;
    let currentChain = "0x1";
    const provider: Eip1193Provider = {
      async request({ method, params }) {
        calls.push(method);
        if (method === "eth_chainId") return currentChain;
        if (method === "wallet_switchEthereumChain") {
          if (!added) {
            const err = new Error("Unrecognized chain") as Error & { code?: number };
            err.code = 4902;
            throw err;
          }
          currentChain = "0x128";
          return null;
        }
        if (method === "wallet_addEthereumChain") {
          const first = Array.isArray(params) ? params[0] : undefined;
          assert.ok(isRecord(first) && String(first.chainId).toLowerCase() === "0x128", "Must add chainId 0x128");
          added = true;
          currentChain = "0x128";
          return null;
        }
        if (method === "eth_requestAccounts") {
          assert.ok(added, "Must add 0x128 chain before eth_requestAccounts");
          return [OWNER];
        }
        return null;
      },
    };
    const account = await mod.connectHederaWallet(provider);
    assert.equal(account.toLowerCase(), OWNER);
    assert.ok(calls.includes("wallet_addEthereumChain"), "Missing wallet_addEthereumChain fallback on 4902");
  }),
);

checks.push(
  await runCheck("exact_gas_price_zero_tip_and_no_padding", true, async () => {
    const GAS_PRICE = 720_000_000_000n; // 720 gwei
    const GAS_LIMIT = 21_000n;
    const provider: Eip1193Provider = {
      async request({ method }) {
        if (method === "eth_gasPrice") return "0x" + GAS_PRICE.toString(16);
        if (method === "eth_estimateGas") return "0x" + GAS_LIMIT.toString(16);
        return RELAY_READS[method] ?? null;
      },
    };
    const tx = await mod.buildFundTxParams(provider, OWNER, SPENDER, 2);
    assert.equal(tx.from.toLowerCase(), OWNER);
    assert.equal(tx.to.toLowerCase(), SPENDER);
    assert.equal(BigInt(tx.value ?? "0x0"), 2n * 10n ** 18n, "2 HBAR must equal 2e18 weibars");
    assert.equal(BigInt(tx.maxFeePerGas), GAS_PRICE, "maxFeePerGas must equal exact eth_gasPrice");
    assert.equal(BigInt(tx.maxPriorityFeePerGas), 0n, "maxPriorityFeePerGas must be 0");
    assert.equal(BigInt(tx.gas), GAS_LIMIT, "gas must equal unpadded relay eth_estimateGas");
    const totalWei = BigInt(tx.value ?? "0x0") + BigInt(tx.gas) * BigInt(tx.maxFeePerGas);
    assert.ok(totalWei <= 45n * 10n ** 17n, `Total upfront wei ${totalWei} exceeds 4.5 HBAR`);
  }),
);

checks.push(
  await runCheck("precompile_016a_hbar_approve_tinybars", true, async () => {
    const call = mod.buildRefillBudgetCall(OWNER, SPENDER, 2);
    assert.equal(call.to.toLowerCase(), PRECOMPILE_016A, `Expected target ${PRECOMPILE_016A}, got ${call.to}`);
    const hex = call.data.toLowerCase();
    assert.ok(
      hex.startsWith(SEL_INT256) || hex.startsWith(SEL_INT64),
      `Expected hbarApprove selector (${SEL_INT256} or ${SEL_INT64}), got ${hex.slice(0, 10)}`,
    );
    assert.equal(hex.length, 10 + 64 * 3, `Expected 3 ABI-encoded args, got hex len ${hex.length}`);
    const argOwner = "0x" + hex.slice(10 + 24, 10 + 64);
    const argSpender = "0x" + hex.slice(10 + 64 + 24, 10 + 128);
    const argAmount = BigInt("0x" + hex.slice(10 + 128, 10 + 192));
    assert.equal(argOwner, OWNER);
    assert.equal(argSpender, SPENDER);
    assert.equal(argAmount, 200_000_000n, "2 HBAR allowance must encode 200000000 tinybars");
  }),
);

checks.push(
  await runCheck("polls_block_advance_after_receipt", true, async () => {
    const HASH1 = "0x" + "11".repeat(32);
    let blockReadsAfterReceipt = 0;
    let receiptFetched = false;
    const provider: Eip1193Provider = {
      async request({ method }) {
        if (method === "eth_getTransactionReceipt") {
          receiptFetched = true;
          return { blockNumber: "0xa", status: "0x1" };
        }
        if (method === "eth_getTransactionByHash") {
          return { hash: HASH1, blockNumber: "0xa" };
        }
        if (method === "eth_blockNumber") {
          if (!receiptFetched) return "0xa";
          blockReadsAfterReceipt += 1;
          return blockReadsAfterReceipt >= 2 ? "0xb" : "0xa";
        }
        return RELAY_READS[method] ?? null;
      },
    };
    const res = await mod.submitAndWaitNextReady(provider, async () => HASH1, undefined, 1);
    assert.equal(res.txHash, HASH1);
    assert.equal(res.receiptBlockHex.toLowerCase(), "0xa");
    assert.ok(
      blockReadsAfterReceipt >= 2,
      `Must poll eth_blockNumber until block advances past 0xa (polls=${blockReadsAfterReceipt})`,
    );
  }),
);

checks.push(
  await runCheck("reverted_receipt_throws", true, async () => {
    const HASH_REV = "0x" + "22".repeat(32);
    const provider: Eip1193Provider = {
      async request({ method }) {
        if (method === "eth_getTransactionReceipt") return { blockNumber: "0xa", status: "0x0" };
        if (method === "eth_getTransactionByHash") return { hash: HASH_REV, blockNumber: "0xa" };
        if (method === "eth_blockNumber") return "0xb";
        return null;
      },
    };
    await assert.rejects(
      () => mod.submitAndWaitNextReady(provider, async () => HASH_REV, undefined, 1),
      /fail|revert|status/i,
    );
  }),
);

checks.push(
  await runCheck("waits_for_new_account_readiness", true, async () => {
    const HASH_READY = "0x" + "33".repeat(32);
    let checksMade = 0;
    const provider: Eip1193Provider = {
      async request({ method }) {
        if (method === "eth_getTransactionReceipt") return { blockNumber: "0xa", status: "0x1" };
        if (method === "eth_getTransactionByHash") return { hash: HASH_READY, blockNumber: "0xa" };
        if (method === "eth_blockNumber") return "0xb";
        return null;
      },
    };
    await mod.submitAndWaitNextReady(
      provider,
      async () => HASH_READY,
      async () => {
        checksMade += 1;
        return checksMade >= 2;
      },
      1,
    );
    assert.ok(checksMade >= 2, `Expected polling checkAccountReady until true, got ${checksMade}`);
  }),
);

console.log(JSON.stringify(summarizeChecks("task2", runDir, checks), null, 2));
