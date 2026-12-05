import { callModel } from "./openai.ts";
import fs from "node:fs";
import path from "node:path";
import {
  exportChatsCore,
  renderReviewMarkdown,
  sha256Bytes,
  sha256Text,
  ChatsRefused,
  type ChatsApproval,
  type ChatsExport,
} from "./chats-core.ts";
import type { ContextualPiiOptions, RedactOptions } from "./redact-core.ts";
import { normalizeRepoRoot } from "./redact.ts";
import type { ParsedChat } from "./types.ts";

export * from "./chats-core.ts";

export const DEFAULT_CHATS_DIR = path.join("data", "chats");
export const DEFAULT_APPROVALS_FILE = path.join("data", "chat-approvals.json");

/** Node wrapper preserves CLI model access and relative repository-root handling. */
export function exportChats(
  chat: ParsedChat,
  options: RedactOptions & ContextualPiiOptions = {},
): Promise<ChatsExport> {
  return exportChatsCore(chat, {
    ...options,
    ...(options.repoRoot ? { repoRoot: normalizeRepoRoot(options.repoRoot) } : {}),
    modelCall: options.modelCall ?? callModel,
  });
}

export function sha256File(filePath: string): string {
  return sha256Bytes(fs.readFileSync(filePath));
}

/** Writes `<hash>.jsonl` and its review copy `<hash>.md`. Returns their paths and the file's sha256. */
export function writeChatsExport(
  exported: ChatsExport,
  dir: string = DEFAULT_CHATS_DIR,
): { chatHash: string; jsonlPath: string; markdownPath: string; sha256: string } {
  const chatHash = exported.records.find((record) => !record.sidechain)?.id ?? exported.records[0]?.id;
  if (!chatHash) {
    throw new ChatsRefused("The chat has no messages to export.");
  }
  fs.mkdirSync(dir, { recursive: true });
  const jsonlPath = path.join(dir, `${chatHash}.jsonl`);
  const markdownPath = path.join(dir, `${chatHash}.md`);
  fs.writeFileSync(jsonlPath, exported.jsonl, "utf8");
  fs.writeFileSync(markdownPath, renderReviewMarkdown(exported.records), "utf8");
  return { chatHash, jsonlPath, markdownPath, sha256: sha256File(jsonlPath) };
}

function readApprovals(approvalsPath: string): ChatsApproval[] {
  if (!fs.existsSync(approvalsPath)) return [];
  const parsed: unknown = JSON.parse(fs.readFileSync(approvalsPath, "utf8"));
  if (!Array.isArray(parsed)) {
    throw new Error(`Invalid approvals file at ${approvalsPath}: expected a JSON array`);
  }
  return parsed as ChatsApproval[];
}

/** Records the seller's sign-off on the exact exported file. */
export function approveChats(
  chatHash: string,
  consent: string[],
  options: { dir?: string; approvalsPath?: string; now?: Date } = {},
): ChatsApproval {
  const names = consent.map((name) => name.trim()).filter(Boolean);
  if (names.length === 0) {
    throw new Error("Name everyone in the chat who agreed to the sale, for example --consent \"Kunal,Tyra\".");
  }
  const jsonlPath = path.join(options.dir ?? DEFAULT_CHATS_DIR, `${chatHash}.jsonl`);
  if (!fs.existsSync(jsonlPath)) {
    throw new Error(`No export at ${jsonlPath}. Run vault trajectory export first.`);
  }
  const approvalsPath = options.approvalsPath ?? DEFAULT_APPROVALS_FILE;
  const approval: ChatsApproval = {
    chatHash,
    sha256: sha256File(jsonlPath),
    approvedAt: (options.now ?? new Date()).toISOString(),
    consent: names,
  };
  const others = readApprovals(approvalsPath).filter((entry) => entry.chatHash !== chatHash);
  fs.mkdirSync(path.dirname(approvalsPath), { recursive: true });
  fs.writeFileSync(approvalsPath, `${JSON.stringify([...others, approval], null, 2)}\n`, "utf8");
  return approval;
}

/** True only if the chat was approved and its file still has exactly the approved content. */
export function checkChatsApproval(
  chatHash: string,
  options: { dir?: string; approvalsPath?: string } = {},
): { approved: true; approval: ChatsApproval } | { approved: false; reason: string } {
  const approval = readApprovals(options.approvalsPath ?? DEFAULT_APPROVALS_FILE).find(
    (entry) => entry.chatHash === chatHash,
  );
  if (!approval) return { approved: false, reason: "not approved" };
  const jsonlPath = path.join(options.dir ?? DEFAULT_CHATS_DIR, `${chatHash}.jsonl`);
  if (!fs.existsSync(jsonlPath)) return { approved: false, reason: "export file is missing" };
  if (sha256File(jsonlPath) !== approval.sha256) {
    return { approved: false, reason: "the file changed after it was approved" };
  }
  return { approved: true, approval };
}
