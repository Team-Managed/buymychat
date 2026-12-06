import type { TypedDataDomain } from "viem";

export const AUTHORIZE_DEVICE_TYPES = {
  AuthorizeDevice: [
    { name: "owner", type: "address" },
    { name: "device", type: "address" },
    { name: "ensName", type: "string" },
    { name: "expiresAt", type: "uint256" },
  ],
} as const;

export const REVOKE_DEVICE_TYPES = {
  RevokeDevice: [
    { name: "owner", type: "address" },
    { name: "device", type: "address" },
    { name: "nonce", type: "uint256" },
  ],
} as const;

export type DeviceRecord = {
  owner: string;
  device: string;
  ensName: string;
  expiresAt: number;
  revokedAt: number | null;
};

export type DeviceAuthDeps = {
  resolveEnsAddress: (ensName: string) => Promise<string | null>;
};

export type RegisterDeviceInput = {
  owner: string;
  device: string;
  ensName: string;
  expiresAt: number;
  signature: `0x${string}`;
  nowMs?: number;
};

export type RevokeDeviceInput = {
  owner: string;
  device: string;
  nonce: number;
  actor: string;
  signature: `0x${string}`;
  nowMs?: number;
};

export type AuthRequestInput = {
  ensName: string;
  signer: string;
  message: string;
  signature: `0x${string}`;
  nowMs?: number;
};

export type PublishGraphInput = AuthRequestInput & {
  body: {
    nodes?: Array<{ id: string }>;
    edges?: Array<{ from: string; to: string }>;
  };
};

export type DeviceAuthService = {
  registerDevice(input: RegisterDeviceInput): Promise<{
    status: number;
    ok: boolean;
    device?: DeviceRecord;
    error?: string;
  }>;
  revokeDevice(input: RevokeDeviceInput): Promise<{
    status: number;
    ok: boolean;
    error?: string;
  }>;
  listDevices(owner: string): Promise<DeviceRecord[]>;
  authenticateRequest(input: AuthRequestInput): Promise<{
    status: number;
    ok: boolean;
    mode?: "owner" | "device";
    error?: string;
  }>;
  publishGraph(input: PublishGraphInput): Promise<{
    status: number;
    ok: boolean;
    storedCount?: number;
    error?: string;
  }>;
};

export function getDeviceAuthDomain(): TypedDataDomain {
  return {
    name: "BuyMyChatDevice",
    version: "1",
    chainId: 296,
  };
}

export function createDeviceAuthService(_deps: DeviceAuthDeps): DeviceAuthService {
  return {
    async registerDevice() {
      return { status: 501, ok: false, error: "Not implemented" };
    },
    async revokeDevice() {
      return { status: 501, ok: false, error: "Not implemented" };
    },
    async listDevices() {
      return [];
    },
    async authenticateRequest() {
      return { status: 501, ok: false, error: "Not implemented" };
    },
    async publishGraph() {
      return { status: 501, ok: false, error: "Not implemented" };
    },
  };
}
