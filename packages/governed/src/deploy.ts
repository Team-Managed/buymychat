import { formatEther, parseEther } from "viem";
import { sepolia } from "viem/chains";
import { BasicFactory, basicFactorySendGasLimit, getOfficialBasicMint } from "@bloxchain/sdk";
import { feeCap, keys, network, pub, readState, saveState, txUrl, wallet } from "./sepolia.ts";

// Step 1 (BMC-55): mint a Bloxchain BasicAccount through the official BasicFactory on Sepolia. The ENS admin key is
// its owner; a separate broadcaster submits signed requests, and a separate recovery key can replace the owner.
// Deterministic, so running it again finds the same account instead of minting another.

const { owner, broadcaster, recovery } = keys();
const state = readState();
const factory = new BasicFactory(pub, wallet(owner), getOfficialBasicMint(network).factory, sepolia, basicFactorySendGasLimit(network));
const account = await factory.predictClone({ deployer: owner.address, initialOwner: owner.address, index: 0n });

// The broadcaster pays gas for every request it submits, so it needs a little Sepolia ETH.
if ((await pub.getBalance({ address: broadcaster.address })) < parseEther("0.0002")) {
  const fee = await feeCap();
  const hash = await wallet(owner).sendTransaction({ to: broadcaster.address, value: parseEther("0.0005"), maxFeePerGas: fee, maxPriorityFeePerGas: fee });
  await pub.waitForTransactionReceipt({ hash });
  state.txs.fundBroadcaster = hash;
}

const code = await pub.getCode({ address: account });
if (code && code !== "0x") {
  console.log(`Already minted: ${account}`);
} else {
  const result = await factory.cloneBloxDeterministic(
    { initialOwner: owner.address, broadcaster: broadcaster.address, recovery: recovery.address, timeLockPeriodSec: 86_400n, index: 0n },
    // Public RPCs may refuse a 100M-gas eth_call, so a failed simulation only warns. The fee cap bounds the cost.
    { from: owner.address, gasPrice: await feeCap(), simulationMode: "warn-only" },
  );
  const receipt = await result.wait();
  if (receipt.status !== "success") throw new Error(`The mint reverted: ${txUrl(result.hash)}`);
  state.txs.mint = result.hash;
  console.log(`Minted ${account}, gas ${receipt.gasUsed}: ${txUrl(result.hash)}`);
}
saveState({ ...state, account });
console.log(JSON.stringify({ account, owner: owner.address, broadcaster: broadcaster.address, recovery: recovery.address, ownerBalance: formatEther(await pub.getBalance({ address: owner.address })) }, null, 2));
