"use server";

import { getSql, handleListDevices, type RegisteredDevice } from "@buymychat/agents";
import type { DeviceApproval } from "@buymychat/wallet/approval";
import { ens } from "@/lib/api";

/** A page-private server action; it returns device metadata only after validating the browser's owner approval. */
export async function listWalletDevices(approval: DeviceApproval, name: string): Promise<RegisteredDevice[]> {
  const result = await handleListDevices({ ...approval, name }, { sql: getSql(), isController: ens });
  if (result.status !== 200) {
    const body = result.body as { error?: unknown };
    throw new Error(typeof body.error === "string" ? body.error : "Could not load this owner's devices.");
  }
  return (result.body as { devices: RegisteredDevice[] }).devices;
}
