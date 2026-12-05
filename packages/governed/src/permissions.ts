import { keccak256, toBytes, toFunctionSelector, type Address, type Hex } from "viem";
import { EngineBlox, GUARD_CONTROLLER_FUNCTION_SELECTORS, TxAction, type FunctionPermissionForEncoding } from "@bloxchain/sdk";

// What a device may do through the governed account (BMC-55). The account's guard knows two resolver functions:
// setText (listing records such as the price) and setAddress (the ETH address that receives payouts). DEVICE may sign
// requests for setText only. The broadcaster may submit both, so a device's setAddress request reaches the account and
// is rejected there, on-chain: SignerNotAuthorized(device).

export const SET_TEXT = toFunctionSelector("setText(bytes,string,string)");
export const SET_ADDRESS = toFunctionSelector("setAddress(bytes,uint256,bytes)");
export const DEVICE_ROLE: Hex = keccak256(toBytes("DEVICE"));
/** The handler every device request goes through: one meta-transaction, executed at once, with no time lock. */
export const HANDLER = GUARD_CONTROLLER_FUNCTION_SELECTORS.REQUEST_AND_APPROVE_EXECUTION_SELECTOR;

const SIGN = 1 << TxAction.SIGN_META_REQUEST_AND_APPROVE;
const SUBMIT = 1 << TxAction.EXECUTE_META_REQUEST_AND_APPROVE;

/** The resolver functions the guard registers, each callable only on the governed name's resolver. */
export const GUARDED_FUNCTIONS = [
  { selector: SET_TEXT, signature: "setText(bytes,string,string)", operation: "ENS_SET_TEXT" },
  { selector: SET_ADDRESS, signature: "setAddress(bytes,uint256,bytes)", operation: "ENS_SET_ADDRESS" },
] as const;

export type Grant = { role: Hex; permission: FunctionPermissionForEncoding };

/**
 * The grants for the DEVICE role and the broadcaster. `handlerFor` is the handler's own handlerForSelectors, read from
 * the account's schema. A registered resolver selector points to itself.
 */
export function deviceGrants(handlerFor: readonly Hex[]): Grant[] {
  return [
    { role: DEVICE_ROLE, permission: { functionSelector: HANDLER, grantedActionsBitmap: SIGN, handlerForSelectors: handlerFor } },
    { role: DEVICE_ROLE, permission: { functionSelector: SET_TEXT, grantedActionsBitmap: SIGN, handlerForSelectors: [SET_TEXT] } },
    { role: EngineBlox.BROADCASTER_ROLE, permission: { functionSelector: SET_TEXT, grantedActionsBitmap: SUBMIT, handlerForSelectors: [SET_TEXT] } },
    { role: EngineBlox.BROADCASTER_ROLE, permission: { functionSelector: SET_ADDRESS, grantedActionsBitmap: SUBMIT, handlerForSelectors: [SET_ADDRESS] } },
  ];
}

export type DeviceRole = { role: Hex; name: string; maxWallets: bigint; wallet: Address };
export const deviceRole = (wallet: Address): DeviceRole => ({ role: DEVICE_ROLE, name: "DEVICE", maxWallets: 1n, wallet });
