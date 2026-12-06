# Device Authorization & ENS Ownership Starter

Minimal TypeScript device registry and request authentication module using `viem` EIP-712 typed-data and message signatures.

## Goal

Implement `getDeviceAuthDomain()` and `createDeviceAuthService(deps)` in `src/device-auth.ts`:

1. **Cross-chain MetaMask signing (`getDeviceAuthDomain`)**: Users sign `AuthorizeDevice` and `RevokeDevice` typed-data requests from MetaMask while connected to either Sepolia or Hedera Testnet without being rejected for chain mismatches; distinct EIP-712 primary type structs prevent cross-type replay.
2. **Registration (`registerDevice`)**:
   - Verify the owner's `AuthorizeDevice` EIP-712 signature and validate expiry (`expiresAt > now`).
   - Require a normalized ENS name whose resolved ETH address (`deps.resolveEnsAddress`) matches the approving owner before storing any device.
   - Normalize addresses and ENS names consistently so checksum/case differences do not break lookups or allow duplicates.
   - Protect existing devices from takeover by another owner (`409`), and never permit re-registering a previously revoked device key (`409`).
3. **Revocation (`revokeDevice`)**: Allow either the device's owner or the device itself to sign `RevokeDevice` and mark the device revoked in persistent/retained history.
4. **Authentication & Publish (`authenticateRequest`, `publishGraph`)**:
   - Accept requests signed either directly by the ENS ETH address (`mode: "owner"`) or by an active, unrevoked, unexpired device approved by that owner (`mode: "device"`).
   - Return `410` specifically when an incoming request is signed by a revoked device key (vs. `401`/`403` for expired or unauthorized keys).
   - In `publishGraph`, enforce authentication before validating the publish body; once authenticated, reject empty node sets or dangling edges cleanly with `400` without storing partial state.

## Scripts

- `npm run typecheck`
- `npm test`
