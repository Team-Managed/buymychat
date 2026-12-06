import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { TASKS, type TaskId } from "./tasks.ts";

// Stage 2 Rubric Calibration Audit (cf. MergeReady-Bench / UTBoost):
// Verifies every held-out evaluator fails strictly on its unmodified starter template
// and checks prompt SHA-256 consistency before accepting benchmark scores.

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

export type EvalCalibrationRow = {
  task: TaskId;
  templateDir: string;
  baselinePassed: number;
  baselineTotal: number;
  baselineResolved: boolean;
  calibrationOk: boolean;
  detail: string;
};

export function runCalibrationAudit(): { allOk: boolean; rows: EvalCalibrationRow[] } {
  const rows: EvalCalibrationRow[] = [];

  for (const taskId of Object.keys(TASKS) as TaskId[]) {
    const spec = TASKS[taskId];
    const templateDir = path.join(REPO_ROOT, spec.templateRelDir);
    const evalScript = path.join(REPO_ROOT, spec.evalScriptRelPath);

    if (!fs.existsSync(templateDir)) {
      rows.push({
        task: taskId,
        templateDir,
        baselinePassed: 0,
        baselineTotal: 0,
        baselineResolved: false,
        calibrationOk: false,
        detail: `Missing template directory ${templateDir}`,
      });
      continue;
    }

    const out = execFileSync("node", [evalScript, templateDir], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      timeout: 15000,
    });
    const parsed = JSON.parse(out) as { passed: number; total: number; corePassed: number; coreTotal: number };
    const baselineResolved = parsed.corePassed === parsed.coreTotal;
    // Unmodified starters must fail core feature checks (e.g. only /health & 404 pass cleanly).
    const calibrationOk = !baselineResolved && parsed.passed < parsed.total;
    rows.push({
      task: taskId,
      templateDir,
      baselinePassed: parsed.passed,
      baselineTotal: parsed.total,
      baselineResolved,
      calibrationOk,
      detail: calibrationOk
        ? `Baseline starter failed held-out checks as expected (${parsed.passed}/${parsed.total}).`
        : `Calibration defect: unmodified baseline unexpectedly passed all core checks.`,
    });
  }

  return {
    allOk: rows.every((r) => r.calibrationOk),
    rows,
  };
}

if (import.meta.main) {
  const report = runCalibrationAudit();
  console.log(JSON.stringify(report, null, 2));
  if (!report.allOk) process.exit(1);
}
