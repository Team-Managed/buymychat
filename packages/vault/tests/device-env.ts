import type test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { deviceDir, saveDevice } from "@buymychat/wallet/device";

/**
 * Points the vault at a throwaway approved device (XDG_CONFIG_HOME in a temp folder) and sets the given env,
 * restoring everything when the test ends.
 */
export function withTestDevice(t: test.TestContext, key: Hex, env: Record<string, string | undefined>): void {
  const names = ["XDG_CONFIG_HOME", "OPENAI_API_KEY", "BUYMYCHAT_API_URL", "SELLER_ENS_NAME", "CREATOR_ENS_NAME", ...Object.keys(env)];
  const saved = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "vault-device-"));
  t.after(() => {
    for (const name of names) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
    fs.rmSync(home, { recursive: true, force: true });
  });
  delete process.env.OPENAI_API_KEY;
  delete process.env.SELLER_ENS_NAME;
  delete process.env.CREATOR_ENS_NAME;
  process.env.XDG_CONFIG_HOME = home;
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  const address = privateKeyToAccount(key).address;
  saveDevice(
    {
      privateKey: key,
      address,
      createdAt: "2026-12-05T10:00:00Z",
      name: "kunal.buymychat.eth",
      approval: { owner: address, device: address, expiresAt: Math.floor(Date.now() / 1000) + 3600, signature: "0x00" },
    },
    { dir: deviceDir() },
  );
}
