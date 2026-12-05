import { sha256, toBytes } from "viem";
import type { NodeType } from "./types.ts";

export function normalizeTitle(title: string): string {
  return title.trim().toLowerCase().replace(/[`'"]/g, "").replace(/\s+/g, " ");
}

export function deterministicNodeId(type: NodeType, title: string, scopeId: string): string {
  return sha256(toBytes(`${type}\0${normalizeTitle(title)}\0${scopeId}`)).slice(2, 14);
}
