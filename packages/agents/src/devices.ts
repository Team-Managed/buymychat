import "server-only";
import { getAddress, isAddress, isAddressEqual, isHex, type Address } from "viem";
import { isNormalizedEnsName, SIGNATURE_MAX_AGE_SECONDS } from "@buymychat/vault";
import { approvalSigner, revocationSigner, type DeviceApproval, type DeviceRevocation } from "@buymychat/wallet/approval";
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
 * Stores an owner-signed approval for one of the owner's ENS names. The name's ETH address must be the approving
 * owner, so only people who control a name can add rows. A device keeps its first owner: nobody can take it over by
 * signing a newer approval for its (public) address. Registering again extends it; an older approval changes nothing.
 * A revoked device can't come back (410), so the CLI knows to make a new key.
 */
export async function registerDevice(sql: Sql, request: unknown, isController: ControllerCheck, now = new Date()) {
  const approval = parseApproval(request);
  const name = (request as Record<string, unknown>).name;
  if (typeof name !== "string" || !isNormalizedEnsName(name)) {
    throw new HttpError(400, "Expected name: the normalized ENS name this device acts for");
  }
  const nowSeconds = Math.floor(now.getTime() / 1000);
  if (approval.expiresAt <= nowSeconds) throw new HttpError(403, "This approval has expired. Run vault login again.");
  if (approval.expiresAt > nowSeconds + MAX_APPROVAL_SECONDS) throw new HttpError(400, "Approvals can last at most one year.");
  const signer = await approvalSigner(approval);
  if (!signer || !isAddressEqual(signer, approval.owner)) {
    throw new HttpError(403, "The approval is not signed by the owner it names.");
  }
  if (!(await isController(name, approval.owner))) {
    throw new HttpError(403, `${approval.owner} does not control ${name}.`);
  }
  const device = approval.device.toLowerCase();
  const owner = approval.owner.toLowerCase();
  await sql.query(
    `INSERT INTO devices (device, owner, expires_at, signature, registered_at) VALUES ($1, $2, to_timestamp($3), $4, $5)
     ON CONFLICT (device) DO UPDATE SET expires_at = excluded.expires_at, signature = excluded.signature,
       registered_at = excluded.registered_at
     WHERE devices.revoked_at IS NULL AND devices.owner = excluded.owner AND excluded.expires_at > devices.expires_at`,
    [device, owner, approval.expiresAt, approval.signature, now],
  );
  const [row] = await sql.query("SELECT owner, expires_at, revoked_at FROM devices WHERE device = $1", [device]);
  if (row?.revoked_at) {
    throw new HttpError(410, "This device was removed. Run vault login again to approve a new device key.");
  }
  if (row?.owner !== owner) throw new HttpError(409, "This device is already approved by another owner.");
  return { device: approval.device, owner: approval.owner, name, expiresAt: new Date(String(row.expires_at)).toISOString() };
}

export type RegisteredDevice = {
  device: Address;
  owner: Address;
  expiresAt: string;
  registeredAt: string;
  revokedAt: string | null;
};

/**
 * Lists one owner's devices for the wallet page. The caller proves access with the browser's existing, current
 * AuthorizeDevice approval; the query returns no signatures or key material.
 */
export async function listDevices(
  sql: Sql,
  request: unknown,
  isController: ControllerCheck,
  now = new Date(),
): Promise<{ devices: RegisteredDevice[] }> {
  const approval = parseApproval(request);
  const name = (request as Record<string, unknown>).name;
  if (typeof name !== "string" || !isNormalizedEnsName(name)) {
    throw new HttpError(400, "Expected name: the normalized ENS name this device acts for");
  }
  const nowSeconds = Math.floor(now.getTime() / 1000);
  if (approval.expiresAt <= nowSeconds) throw new HttpError(403, "This browser approval has expired. Approve the device again.");
  const signer = await approvalSigner(approval);
  if (!signer || !isAddressEqual(signer, approval.owner) || !(await isController(name, approval.owner))) {
    throw new HttpError(403, "This browser approval does not control the requested ENS name.");
  }

  const [registered] = await sql.query(
    `SELECT signature FROM devices
     WHERE device = $1 AND owner = $2 AND expires_at > $3 AND revoked_at IS NULL`,
    [approval.device.toLowerCase(), approval.owner.toLowerCase(), now],
  );
  if (typeof registered?.signature !== "string" || registered.signature.toLowerCase() !== approval.signature.toLowerCase()) {
    throw new HttpError(403, "This browser device is not currently approved. Approve it again in the wallet.");
  }

  const rows = await sql.query(
    `SELECT device, owner, expires_at, registered_at, revoked_at
     FROM devices WHERE owner = $1 ORDER BY registered_at DESC, device`,
    [approval.owner.toLowerCase()],
  );
  return {
    devices: rows.map((row) => ({
      device: getAddress(String(row.device)),
      owner: getAddress(String(row.owner)),
      expiresAt: new Date(String(row.expires_at)).toISOString(),
      registeredAt: new Date(String(row.registered_at)).toISOString(),
      revokedAt: row.revoked_at == null ? null : new Date(String(row.revoked_at)).toISOString(),
    })),
  };
}

function parseRevocation(request: unknown): DeviceRevocation {
  const r = (request ?? {}) as Record<string, unknown>;
  if (
    typeof r.owner !== "string" || !isAddress(r.owner) ||
    typeof r.device !== "string" || !isAddress(r.device) ||
    !Number.isSafeInteger(r.signedAt) ||
    !isHex(r.signature)
  ) {
    throw new HttpError(400, "Expected { owner, device, signedAt, signature } from RevokeDevice");
  }
  return { owner: getAddress(r.owner), device: getAddress(r.device), signedAt: r.signedAt as number, signature: r.signature };
}

/**
 * Removes a device for good. The device itself (vault logout) or the owner who approved it may sign. The row must
 * name that owner, so nobody can remove someone else's device.
 */
export async function revokeDevice(sql: Sql, request: unknown, now = new Date()) {
  const revocation = parseRevocation(request);
  const age = Math.floor(now.getTime() / 1000) - revocation.signedAt;
  if (age > SIGNATURE_MAX_AGE_SECONDS || age < -60) {
    throw new HttpError(403, "The signature is too old or from the future. Sign the request again.");
  }
  const signer = await revocationSigner(revocation);
  if (!signer || !(isAddressEqual(signer, revocation.owner) || isAddressEqual(signer, revocation.device))) {
    throw new HttpError(403, "Only the device, or the owner who approved it, can remove it.");
  }
  const rows = await sql.query(
    "UPDATE devices SET revoked_at = COALESCE(revoked_at, $3) WHERE device = $1 AND owner = $2 RETURNING revoked_at",
    [revocation.device.toLowerCase(), revocation.owner.toLowerCase(), now],
  );
  if (rows.length === 0) throw new HttpError(404, `No device ${revocation.device} approved by ${revocation.owner}.`);
  return { device: revocation.device, revokedAt: new Date(String(rows[0]!.revoked_at)).toISOString() };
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

/** POST /api/devices: a device registers the approval its owner signed in MetaMask, for one of the owner's names. */
export function handleRegisterDevice(request: unknown, deps: { sql: Sql; isController: ControllerCheck }): Promise<HandlerResult> {
  return respond("register device", () => registerDevice(deps.sql, request, deps.isController));
}

/** Wallet page server action: lists public device metadata for the owner of a registered browser device. */
export function handleListDevices(request: unknown, deps: { sql: Sql; isController: ControllerCheck }): Promise<HandlerResult> {
  return respond("list devices", () => listDevices(deps.sql, request, deps.isController));
}

/** POST /api/devices/revoke: the device, or its owner, removes it. Its next request gets 403. */
export function handleRevokeDevice(request: unknown, deps: { sql: Sql }): Promise<HandlerResult> {
  return respond("revoke device", () => revokeDevice(deps.sql, request));
}
