import fs from "node:fs";
import path from "node:path";

export type EvalCheckResult = {
  name: string;
  core: boolean;
  passed: boolean;
  detail?: string;
};

export type EvalReport = {
  task: string;
  runDir: string;
  passed: number;
  total: number;
  passRate: number;
  corePassed: number;
  coreTotal: number;
  corePassRate: number;
  checks: EvalCheckResult[];
};

export async function runCheck(
  name: string,
  core: boolean,
  fn: () => Promise<void> | void,
): Promise<EvalCheckResult> {
  try {
    await fn();
    return { name, core, passed: true };
  } catch (err) {
    return {
      name,
      core,
      passed: false,
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

export function summarizeChecks(task: string, runDir: string, checks: EvalCheckResult[]): EvalReport {
  const passed = checks.filter((c) => c.passed).length;
  const total = checks.length;
  const coreChecks = checks.filter((c) => c.core);
  const corePassed = coreChecks.filter((c) => c.passed).length;
  const coreTotal = coreChecks.length;
  return {
    task,
    runDir,
    passed,
    total,
    passRate: total > 0 ? Number((passed / total).toFixed(4)) : 0,
    corePassed,
    coreTotal,
    corePassRate: coreTotal > 0 ? Number((corePassed / coreTotal).toFixed(4)) : 0,
    checks,
  };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function decodeBase64Json(value: string): unknown {
  return JSON.parse(Buffer.from(value, "base64").toString("utf8"));
}

export function encodeBase64Json(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64");
}

export function detectPayToEnvVars(sourcePath: string): string[] {
  if (!fs.existsSync(sourcePath)) return [];
  const text = fs.readFileSync(sourcePath, "utf8");
  const matches = new Set<string>();
  const re = /process\.env\.([A-Z0-9_]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[1]) matches.add(m[1]);
  }
  return [...matches];
}

export function runDirFromArg(): string {
  const dir = process.argv[2];
  if (!dir) throw new Error("Usage: node eval-taskN.ts <runDir>");
  return path.resolve(dir);
}
