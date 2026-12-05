import { recoverTypedDataAddress, type Address, type Hex } from "viem";

// The owner approves a device once from MetaMask (BMC-54, Agent context §7.15). The domain has no chainId, so
// MetaMask signs the same message on Hedera testnet or Sepolia. It is the vault's request-signing domain; the
// struct names differ, so a signature for one type can't be replayed as another.
// The server imports this file alone (@buymychat/wallet/approval), so it never loads the Hedera SDK.

export const DEVICE_DOMAIN = { name: "BuyMyChat", version: "1" } as const;

export const DEVICE_TYPES = {
  AuthorizeDevice: [
    { name: "owner", type: "address" },
    { name: "device", type: "address" },
    { name: "expiresAt", type: "uint256" },
  ],
} as const;

/** The owner's approval of one device, as MetaMask signed it. expiresAt is in Unix seconds. */
export type DeviceApproval = { owner: Address; device: Address; expiresAt: number; signature: Hex };

/** The address that signed this approval, or null if the signature doesn't recover. */
export async function approvalSigner(approval: DeviceApproval): Promise<Address | null> {
  try {
    return await recoverTypedDataAddress({
      domain: DEVICE_DOMAIN,
      types: DEVICE_TYPES,
      primaryType: "AuthorizeDevice",
      message: { owner: approval.owner, device: approval.device, expiresAt: BigInt(approval.expiresAt) },
      signature: approval.signature,
    });
  } catch {
    return null;
  }
}
