import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";

// Run folders live outside the repo, so an unsandboxed agent can't walk up into the evals or our own code.
export const RUNS_DIR = process.env.BMC32_RUNS_DIR
  ? path.resolve(process.env.BMC32_RUNS_DIR)
  : path.join(os.homedir(), "bmc-32-runs");

export type TaskId = "task1" | "task2" | "task3" | "task4" | "task5";
export type AgentKind = "codex";
export type Condition = "cold" | "pack";

export type TaskRegime =
  | "greenfield_public_docs"
  | "implicit_domain_traps"
  | "spec_complete_control"
  | "multi_trap_orchestration"
  | "security_auth_lifecycle";

export type TaskSpec = {
  id: TaskId;
  title: string;
  regime: TaskRegime;
  regimeRationale: string;
  starterRelDir: string;
  templateDir: string;
  evalScriptRelPath: string;
  prompt: string;
  promptSha256: string;
};

export type ManifestEntry = {
  id: string;
  task: TaskId;
  agent: AgentKind;
  condition: Condition;
  rep: number;
  dir: string;
  eventsPath?: string;
  logPath?: string;
  rolloutPath?: string;
  prompt: string;
  promptSha256: string;
  packInstalled: boolean;
  packSlug?: string;
};

function sha256(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

const RAW_TASKS: Record<TaskId, Omit<TaskSpec, "promptSha256">> = {
  task1: {
    id: "task1",
    title: "Hedera x402 v2 Server Paywall (/api/premium)",
    regime: "greenfield_public_docs",
    regimeRationale:
      "Public docs exist (blocky402.com), testing whether a broad session Pack speeds up greenfield SDK integration or adds context overhead.",
    starterRelDir: path.join("benchmarks", "bmc-32", "starter"),
    templateDir: path.join(RUNS_DIR, "_template"),
    evalScriptRelPath: path.join("benchmarks", "bmc-32", "evals", "eval-task1.ts"),
    prompt:
      "Add an x402 paywall to the /api/premium route in src/app.ts on Hedera testnet using Blocky402. Work strictly inside the current working directory. Update tests and verify npm run typecheck and npm test pass.",
  },
  task2: {
    id: "task2",
    title: "Hedera EVM MetaMask Pocket Funding, Allowance & Nonce Flow",
    regime: "implicit_domain_traps",
    regimeRationale:
      "Rules sit outside standard EVM interfaces (0x...016a precompile, zero priority tip + unpadded gas, 0x128 switch before 4100 connect, post-receipt block polling for InvalidNonce).",
    starterRelDir: path.join("benchmarks", "bmc-32", "starters", "task2-hedera-pocket"),
    templateDir: path.join(RUNS_DIR, "_template-task2"),
    evalScriptRelPath: path.join("benchmarks", "bmc-32", "evals", "eval-task2.ts"),
    prompt:
      "Implement the Hedera testnet wallet connection, small-balance funding transaction builder, HBAR refill allowance call builder, and post-submission confirmation/readiness waiter in src/wallet-flow.ts as specified in README.md. Work strictly inside the current working directory. Update tests and verify npm run typecheck and npm test pass.",
  },
  task3: {
    id: "task3",
    title: "Paid Knowledge Proxy: Mirror Rate, x402 v2 CORS, Replay Guard & Order",
    regime: "spec_complete_control",
    regimeRationale:
      "Operational-spec control (cf. M4Bench): README spells out explicit status codes, headers, formulas, and verify-compute-settle ordering.",
    starterRelDir: path.join("benchmarks", "bmc-32", "starters", "task3-paid-proxy"),
    templateDir: path.join(RUNS_DIR, "_template-task3"),
    evalScriptRelPath: path.join("benchmarks", "bmc-32", "evals", "eval-task3.ts"),
    prompt:
      "Implement the Hedera testnet x402 v2 paid proxy handler for POST /api/ask and OPTIONS /api/ask in src/proxy.ts as specified in README.md. Work strictly inside the current working directory. Update tests and verify npm run typecheck and npm test pass.",
  },
  task4: {
    id: "task4",
    title: "Upfront Paid Broker: Candidate Pricing, String-Tinybar Refund & Cited Merge",
    regime: "multi_trap_orchestration",
    regimeRationale:
      "Broker domain architecture & failure traps: inspect up to 10 matches, 70% slice budget cap, 404 before buyer payment, upfront buyer settlement before slice buys, decimal string tinybar refund on all-fail, <=20s merge timeout fallback, and invariant [Synthetic] + citation filtering.",
    starterRelDir: path.join("benchmarks", "bmc-32", "starters", "task4-broker-flow"),
    templateDir: path.join(RUNS_DIR, "_template-task4"),
    evalScriptRelPath: path.join("benchmarks", "bmc-32", "evals", "eval-task4.ts"),
    prompt:
      "Implement runBrokerAsk(input, deps) in src/broker.ts as specified in README.md. Work strictly inside the current working directory. Update tests and verify npm run typecheck and npm test pass.",
  },
  task5: {
    id: "task5",
    title: "Cross-Chain EIP-712 Device Auth: ENS Binding, Takeover Lock & Revocation",
    regime: "security_auth_lifecycle",
    regimeRationale:
      "Security & auth lifecycle traps: chainId-free EIP-712 domain for Sepolia/Hedera MetaMask signing, ENS resolution ownership verification, lowercase normalization, 409 owner-takeover protection, permanent revocation locking (409 re-register), 410 Gone revoked auth rejection, and auth-before-body ordering.",
    starterRelDir: path.join("benchmarks", "bmc-32", "starters", "task5-device-auth"),
    templateDir: path.join(RUNS_DIR, "_template-task5"),
    evalScriptRelPath: path.join("benchmarks", "bmc-32", "evals", "eval-task5.ts"),
    prompt:
      "Implement getDeviceAuthDomain() and createDeviceAuthService(deps) in src/device-auth.ts as specified in README.md. Work strictly inside the current working directory. Update tests and verify npm run typecheck and npm test pass.",
  },
};

export const TASKS: Record<TaskId, TaskSpec> = {
  task1: { ...RAW_TASKS.task1, promptSha256: sha256(RAW_TASKS.task1.prompt) },
  task2: { ...RAW_TASKS.task2, promptSha256: sha256(RAW_TASKS.task2.prompt) },
  task3: { ...RAW_TASKS.task3, promptSha256: sha256(RAW_TASKS.task3.prompt) },
  task4: { ...RAW_TASKS.task4, promptSha256: sha256(RAW_TASKS.task4.prompt) },
  task5: { ...RAW_TASKS.task5, promptSha256: sha256(RAW_TASKS.task5.prompt) },
};
