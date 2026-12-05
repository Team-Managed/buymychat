import "server-only";
import { getAddress, isAddress, isAddressEqual, isHex, type Address } from "viem";
import { approvalSigner, type DeviceApproval } from "@buymychat/wallet/approval";
import { HttpError, type ControllerCheck } from "./auth.ts";
import type { Sql } from "./db.ts";
import { respond, type HandlerResult } from "./publish.ts";

// Device login (BMC-54, Agent context §7.15). The owner approves a device once from MetaMask, the device registers
// that approval here, and from then on it signs publish and model calls with its own key. No wallet key sits in a
// file on the creator's laptop, and the owner can cut a device off without touching their main key.

/** Approvals longer than this are refused, so a forgotten device doesn't stay trusted forever. */
export const MAX_APPROVAL_SECONDS = 365 * 24 * 3600;

function parseApproval(request: unknown): DeviceApproval {
  const r = (request ?? {}) as Record<string, unknown>;
  if (
    typeof r.owner !== "string" || !isAddress(r.owner) ||
    typeof r.device !== "string" || !isAddress(r.device) ||
    !Number.isSafeInteger(r.expiresAt) ||
    !isHex(r.signature)
  ) {
    throw new HttpError(400, "Expected { owner, device, expiresAt, signature } from AuthorizeDevice");
  }
  return { owner: getAddress(r.owner), device: getAddress(r.device), expiresAt: r.expiresAt as number, signature: r.signature };
}

/**
 * Stores an owner-signed approval. Registering again with a later expiry extends it; an older one changes nothing.
 * A revoked device can't come back.
 */
export async function registerDevice(sql: Sql, request: unknown, now = new Date()) {
  const approval = parseApproval(request);
  const nowSeconds = Math.floor(now.getTime() / 1000);
  if (approval.expiresAt <= nowSeconds) throw new HttpError(403, "This approval has expired. Run vault login again.");
  if (approval.expiresAt > nowSeconds + MAX_APPROVAL_SECONDS) throw new HttpError(400, "Approvals can last at most one year.");
  const signer = await approvalSigner(approval);
  if (!signer || !isAddressEqual(signer, approval.owner)) {
    throw new HttpError(403, "The approval is not signed by the owner it names.");
  }
  const device = approval.device.toLowerCase();
  await sql.query(
    `INSERT INTO devices (device, owner, expires_at, signature, registered_at) VALUES ($1, $2, to_timestamp($3), $4, $5)
     ON CONFLICT (device) DO UPDATE SET owner = excluded.owner, expires_at = excluded.expires_at,
       signature = excluded.signature, registered_at = excluded.registered_at
     WHERE devices.revoked_at IS NULL AND excluded.expires_at > devices.expires_at`,
    [device, approval.owner.toLowerCase(), approval.expiresAt, approval.signature, now],
  );
  const [row] = await sql.query("SELECT owner, expires_at, revoked_at FROM devices WHERE device = $1", [device]);
  if (row?.revoked_at) {
    throw new HttpError(403, "This device was removed. Run vault login again to approve a new device key.");
  }
  return { device: approval.device, owner: getAddress(String(row!.owner)), expiresAt: new Date(String(row!.expires_at)).toISOString() };
}

/** The owner who approved this device, if the approval is registered, unexpired and not revoked. */
export async function approvedOwner(sql: Sql, device: Address): Promise<Address | null> {
  const [row] = await sql.query(
    "SELECT owner FROM devices WHERE device = $1 AND revoked_at IS NULL AND expires_at > now()",
    [device.toLowerCase()],
  );
  return row ? getAddress(String(row.owner)) : null;
}

/**
 * Wraps a controller check (the ENS address rule) so an approved device may sign for its owner's names.
 * The owner's own key still works. `sql` is a function so routes don't open a connection at import time.
 */
export function withDevices(isController: ControllerCheck, sql: () => Sql): ControllerCheck {
  return async (owner, signer) => {
    const approver = await approvedOwner(sql(), signer);
    if (approver && (await isController(owner, approver))) return true;
    return isController(owner, signer);
  };
}

/** POST /api/devices: a device registers the approval its owner signed in MetaMask. */
export function handleRegisterDevice(request: unknown, deps: { sql: Sql }): Promise<HandlerResult> {
  return respond("register device", () => registerDevice(deps.sql, request));
}
