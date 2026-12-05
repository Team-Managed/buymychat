import { callModel } from "./openai.ts";
import fs from "node:fs";
import path from "node:path";
import {
  exportTrajectoryCore,
  renderReviewMarkdown,
  sha256Bytes,
  sha256Text,
  TrajectoryRefused,
  type TrajectoryApproval,
  type TrajectoryExport,
} from "./trajectory-core.ts";
import type { ContextualPiiOptions, RedactOptions } from "./redact-core.ts";
import type { ParsedSession } from "./types.ts";

export * from "./trajectory-core.ts";

export const DEFAULT_TRAJECTORY_DIR = path.join("data", "trajectories");
export const DEFAULT_APPROVALS_FILE = path.join("data", "trajectory-approvals.json");

function normalizeRepoRoot(repoRoot: string): string {
  // Keep POSIX absolute roots intact on Windows; imported transcripts can record POSIX paths.
  return /^[A-Za-z]:[\\/]/.test(repoRoot) || repoRoot.startsWith("/") ? repoRoot : path.resolve(repoRoot);
}

/** Node wrapper preserves CLI model access and relative repository-root handling. */
export function exportTrajectory(
  session: ParsedSession,
  options: RedactOptions & ContextualPiiOptions = {},
): Promise<TrajectoryExport> {
  return exportTrajectoryCore(session, {
    ...options,
    ...(options.repoRoot ? { repoRoot: normalizeRepoRoot(options.repoRoot) } : {}),
    modelCall: options.modelCall ?? callModel,
  });
}

export function sha256File(filePath: string): string {
  return sha256Bytes(fs.readFileSync(filePath));
}

/** Writes `<hash>.jsonl` and its review copy `<hash>.md`. Returns their paths and the file's sha256. */
export function writeTrajectoryExport(
  exported: TrajectoryExport,
  dir: string = DEFAULT_TRAJECTORY_DIR,
): { sessionHash: string; jsonlPath: string; markdownPath: string; sha256: string } {
  const sessionHash = exported.records.find((record) => !record.sidechain)?.id ?? exported.records[0]?.id;
  if (!sessionHash) {
    throw new TrajectoryRefused("The session has no messages to export.");
  }
  fs.mkdirSync(dir, { recursive: true });
  const jsonlPath = path.join(dir, `${sessionHash}.jsonl`);
  const markdownPath = path.join(dir, `${sessionHash}.md`);
  fs.writeFileSync(jsonlPath, exported.jsonl, "utf8");
  fs.writeFileSync(markdownPath, renderReviewMarkdown(exported.records), "utf8");
  return { sessionHash, jsonlPath, markdownPath, sha256: sha256File(jsonlPath) };
}

function readApprovals(approvalsPath: string): TrajectoryApproval[] {
  if (!fs.existsSync(approvalsPath)) return [];
  const parsed: unknown = JSON.parse(fs.readFileSync(approvalsPath, "utf8"));
  if (!Array.isArray(parsed)) {
    throw new Error(`Invalid approvals file at ${approvalsPath}: expected a JSON array`);
  }
  return parsed as TrajectoryApproval[];
}

/** Records the creator's sign-off on the exact exported file. */
export function approveTrajectory(
  sessionHash: string,
  consent: string[],
  options: { dir?: string; approvalsPath?: string; now?: Date } = {},
): TrajectoryApproval {
  const names = consent.map((name) => name.trim()).filter(Boolean);
  if (names.length === 0) {
    throw new Error("Name everyone in the chat who agreed to the sale, for example --consent \"Kunal,Tyra\".");
  }
  const jsonlPath = path.join(options.dir ?? DEFAULT_TRAJECTORY_DIR, `${sessionHash}.jsonl`);
  if (!fs.existsSync(jsonlPath)) {
    throw new Error(`No export at ${jsonlPath}. Run vault trajectory export first.`);
  }
  const approvalsPath = options.approvalsPath ?? DEFAULT_APPROVALS_FILE;
  const approval: TrajectoryApproval = {
    sessionHash,
    sha256: sha256File(jsonlPath),
    approvedAt: (options.now ?? new Date()).toISOString(),
    consent: names,
  };
  const others = readApprovals(approvalsPath).filter((entry) => entry.sessionHash !== sessionHash);
  fs.mkdirSync(path.dirname(approvalsPath), { recursive: true });
  fs.writeFileSync(approvalsPath, `${JSON.stringify([...others, approval], null, 2)}\n`, "utf8");
  return approval;
}

/** True only if the session was approved and its file still has exactly the approved content. */
export function checkTrajectoryApproval(
  sessionHash: string,
  options: { dir?: string; approvalsPath?: string } = {},
): { approved: true; approval: TrajectoryApproval } | { approved: false; reason: string } {
  const approval = readApprovals(options.approvalsPath ?? DEFAULT_APPROVALS_FILE).find(
    (entry) => entry.sessionHash === sessionHash,
  );
  if (!approval) return { approved: false, reason: "not approved" };
  const jsonlPath = path.join(options.dir ?? DEFAULT_TRAJECTORY_DIR, `${sessionHash}.jsonl`);
  if (!fs.existsSync(jsonlPath)) return { approved: false, reason: "export file is missing" };
  if (sha256File(jsonlPath) !== approval.sha256) {
    return { approved: false, reason: "the file changed after it was approved" };
  }
  return { approved: true, approval };
}
