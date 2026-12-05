import { encodeFunctionData, parseAbi, type Address, type Hex } from "viem";

// Transactions the owner sends from MetaMask (BMC-53), for vault login's page now and BMC-43's wallet page later.
// They go through Hedera's system contracts, because MetaMask refuses to send data to the user's own address,
// so HIP-906's per-account facade can't be used. Leave gas to MetaMask's estimate: Hedera charges up to 80% of the
// gas limit even when it isn't used.

const ACCOUNT_SERVICE: Address = "0x000000000000000000000000000000000000016a";
const accountService = parseAbi(["function hbarApprove(address owner, address spender, int256 amount) returns (int64)"]);
const TOKEN_SERVICE: Address = "0x0000000000000000000000000000000000000167";
const tokenService = parseAbi([
  "function cryptoTransfer(((address accountID, int64 amount, bool isApproval)[] transfers) transferList, (address token, (address accountID, int64 amount, bool isApproval)[] transfers, (address senderAccountID, address receiverAccountID, int64 serialNumber, bool isApproval)[] nftTransfers)[] tokenTransfers) returns (int64)",
]);

export type OwnerCall = { to: Address; data: Hex };

export const tinybars = (hbar: number): bigint => BigInt(Math.round(hbar * 1e8));

/** Sets the device's refill budget, an HBAR allowance from the owner to the pocket. Zero revokes it. */
export function budgetCall(owner: Address, device: Address, hbar: number): OwnerCall {
  return { to: ACCOUNT_SERVICE, data: encodeFunctionData({ abi: accountService, functionName: "hbarApprove", args: [owner, device, tinybars(hbar)] }) };
}

/**
 * Pulls HBAR out of a device's pocket back to the owner with the recovery allowance the device granted at setup.
 * This works even when the device key is lost. Use the pocket's EVM alias (the device address), not its long-zero form.
 */
export function sweepCall(device: Address, owner: Address, hbar: number): OwnerCall {
  const amount = tinybars(hbar);
  return {
    to: TOKEN_SERVICE,
    data: encodeFunctionData({
      abi: tokenService,
      functionName: "cryptoTransfer",
      args: [{ transfers: [{ accountID: device, amount: -amount, isApproval: true }, { accountID: owner, amount, isApproval: false }] }, []],
    }),
  };
}
