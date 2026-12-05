import { sepolia } from "viem/chains";
import {
  encodeAddFunctionToRole, encodeAddTargetToWhitelist, encodeAddWallet, encodeCreateRole, encodeRegisterFunction, getOfficialAddress,
  GUARD_CONTROLLER_FUNCTION_SELECTORS as GC, GUARD_CONTROLLER_OPERATION_TYPES, GuardConfigActionType, GuardController, guardConfigBatchExecutionParams,
  resolveHandlerForSelectors, RoleConfigActionType, roleConfigBatchExecutionParams, RUNTIME_RBAC_FUNCTION_SELECTORS as RB, RUNTIME_RBAC_OPERATION_TYPES,
  RuntimeRBAC, TxAction,
} from "@bloxchain/sdk";
import { sign, submit } from "./meta.ts";
import { deviceGrants, deviceRole, GUARDED_FUNCTIONS, HANDLER } from "./permissions.ts";
import { keys, network, pub, readState, saveState, txUrl, wallet } from "./sepolia.ts";

// Step 3 (BMC-55): add a DEVICE role that may update the governed name's text records and nothing else
// (permissions.ts). The owner signs two configuration batches; the broadcaster submits them. The guard batch goes
// first: grants on a selector need its schema to exist.

const { owner, broadcaster, device } = keys();
const state = readState();
const { account, resolver } = state;
if (!account || !resolver) throw new Error("Run deploy.ts and name.ts first.");
const guardDefinitions = getOfficialAddress(network, "GuardControllerDefinitions");
const rbacDefinitions = getOfficialAddress(network, "RuntimeRBACDefinitions");

if (!state.txs.guard) {
  const actions = GUARDED_FUNCTIONS.flatMap((f) => [
    {
      actionType: GuardConfigActionType.REGISTER_FUNCTION,
      data: encodeRegisterFunction(pub, guardDefinitions, f.signature, f.operation, [TxAction.SIGN_META_REQUEST_AND_APPROVE, TxAction.EXECUTE_META_REQUEST_AND_APPROVE]),
    },
    { actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: encodeAddTargetToWhitelist(pub, guardDefinitions, f.selector, resolver) },
  ]);
  const signed = await sign(account, {
    signer: owner,
    handler: GC.GUARD_CONFIG_BATCH_META_SELECTOR,
    executionSelector: GC.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR,
    operationType: GUARD_CONTROLLER_OPERATION_TYPES.CONTROLLER_CONFIG_BATCH,
    target: account,
    params: guardConfigBatchExecutionParams(pub, guardDefinitions, actions),
  });
  state.txs.guard = await submit(40_000_000n, (options) => new GuardController(pub, wallet(broadcaster), account, sepolia).guardConfigBatchRequestAndApprove(signed, options));
  saveState(state);
  console.log(`Guard: setText and setAddress registered, resolver whitelisted: ${txUrl(state.txs.guard)}`);
}

if (!state.txs.roles) {
  const reader = new GuardController(pub, undefined, account, sepolia, owner.address);
  const role = deviceRole(device.address);
  const actions = [
    { actionType: RoleConfigActionType.CREATE_ROLE, data: encodeCreateRole(pub, rbacDefinitions, role.name, role.maxWallets) },
    { actionType: RoleConfigActionType.ADD_WALLET, data: encodeAddWallet(pub, rbacDefinitions, role.role, role.wallet) },
    ...deviceGrants(await resolveHandlerForSelectors(reader, HANDLER)).map((grant) => ({
      actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
      data: encodeAddFunctionToRole(pub, rbacDefinitions, grant.role, grant.permission),
    })),
  ];
  const signed = await sign(account, {
    signer: owner,
    handler: RB.ROLE_CONFIG_BATCH_META_SELECTOR,
    executionSelector: RB.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR,
    operationType: RUNTIME_RBAC_OPERATION_TYPES.ROLE_CONFIG_BATCH,
    target: account,
    params: roleConfigBatchExecutionParams(pub, rbacDefinitions, actions),
  });
  state.txs.roles = await submit(60_000_000n, (options) => new RuntimeRBAC(pub, wallet(broadcaster), account, sepolia).roleConfigBatchRequestAndApprove(signed, options));
  saveState(state);
  console.log(`DEVICE role for ${device.address}, allowed setText only: ${txUrl(state.txs.roles)}`);
}

const rbac = new RuntimeRBAC(pub, undefined, account, sepolia, owner.address);
console.log(JSON.stringify({ account, device: device.address, devicePermissions: await rbac.getActiveRolePermissions(deviceRole(device.address).role) }, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
