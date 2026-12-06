import fs from "node:fs";
import path from "node:path";
import { runCalibrationAudit } from "./eval-audit.ts";
import { runMeasurement } from "./measure.ts";
import { TASKS, type ManifestEntry } from "./tasks.ts";

// End-to-End Evaluation Pipeline for BMC-32:
// Stage 1: Verify manifest integrity & prompt SHA-256 hashes (cross-arm identity).
// Stage 2: Calibrate held-out evaluators against unmodified starter baselines (0 false positives).
// Stage 3: Execute telemetry parsing, workspace hygiene checks, held-out grading & paired bootstrap stats.

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const DATA_DIR = path.join(REPO_ROOT, "data", "bmc-32");
const PIPELINE_REPORT = path.join(DATA_DIR, "pipeline-summary.json");

function verifyPromptIntegrity(manifest: ManifestEntry[]): { ok: boolean; mismatches: string[] } {
  const mismatches: string[] = [];
  for (const entry of manifest) {
    const expected = TASKS[entry.task].promptSha256;
    if (entry.promptSha256 !== expected) {
      mismatches.push(`${entry.id}: promptSha256 mismatch`);
    }
  }
  return { ok: mismatches.length === 0, mismatches };
}

function main(): void {
  const manifestPath = path.join(DATA_DIR, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing manifest at ${manifestPath}. Run benchmarks/bmc-32/setup.ts first.`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as ManifestEntry[];

  console.log("=== Stage 1: Prompt & Manifest Integrity Audit ===");
  const promptAudit = verifyPromptIntegrity(manifest);
  if (!promptAudit.ok) {
    throw new Error(`Prompt audit failed: ${promptAudit.mismatches.join("; ")}`);
  }
  console.log(`Verified ${manifest.length} manifest entries match canonical prompt SHA-256 hashes.`);

  console.log("\n=== Stage 2: Held-Out Evaluator Baseline Calibration Audit ===");
  const calibration = runCalibrationAudit();
  for (const row of calibration.rows) {
    console.log(`- [${row.calibrationOk ? "OK" : "FAIL"}] ${row.task}: ${row.detail}`);
  }
  if (!calibration.allOk) {
    throw new Error("Evaluator calibration failed: baseline starter passed unexpected checks.");
  }

  console.log("\n=== Stage 3: Telemetry, Held-Out Grading & Paired Bootstrap Statistics ===");
  const measured = runMeasurement({ manifestPath });

  const pipelineSummary = {
    generatedAt: new Date().toISOString(),
    stage1PromptAudit: { ok: promptAudit.ok, entries: manifest.length },
    stage2Calibration: calibration,
    stage3Measurement: {
      completedCount: measured.completedCount,
      pendingCount: measured.pendingIds.length,
      pendingIds: measured.pendingIds,
    },
  };
  fs.writeFileSync(PIPELINE_REPORT, JSON.stringify(pipelineSummary, null, 2));

  console.log(measured.markdown);
  if (measured.pendingIds.length > 0) {
    console.log(`Pending runs (${measured.pendingIds.length}): ${measured.pendingIds.join(", ")}`);
  }
}

main();
