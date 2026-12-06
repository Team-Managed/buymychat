import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { TASKS, type ManifestEntry, type TaskId } from "./tasks.ts";

// Runs pending Codex benchmark entries from manifest.json in interleaved Cold+Pack pairs
// with bounded concurrency, writing stdout JSON events to eventsPath and stderr to logPath.

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const DEFAULT_MANIFEST = path.join(REPO_ROOT, "data", "bmc-32", "manifest.json");

function isDone(entry: ManifestEntry): boolean {
  return Boolean(entry.eventsPath && fs.existsSync(entry.eventsPath) && fs.statSync(entry.eventsPath).size > 0);
}

function runCodexOne(entry: ManifestEntry): Promise<{ id: string; code: number | null; ms: number }> {
  return new Promise((resolve) => {
    const start = Date.now();
    fs.mkdirSync(path.dirname(entry.eventsPath!), { recursive: true });
    const outStream = fs.createWriteStream(entry.eventsPath!, { flags: "w" });
    const errStream = fs.createWriteStream(entry.logPath ?? `${entry.eventsPath!}.stderr.log`, { flags: "w" });

    const cmdLine = `codex exec -C "${entry.dir}" --dangerously-bypass-approvals-and-sandbox --json -`;
    const child = spawn(cmdLine, {
      cwd: REPO_ROOT,
      shell: true,
      stdio: ["pipe", "pipe", "pipe"],
    });

    child.stdout.pipe(outStream);
    child.stderr.pipe(errStream);
    child.stdin.write(entry.prompt + "\n");
    child.stdin.end();

    child.on("close", (code) => {
      outStream.end();
      errStream.end();
      const ms = Date.now() - start;
      console.log(`[${entry.id}] exited code=${String(code)} in ${(ms / 1000).toFixed(1)}s`);
      resolve({ id: entry.id, code, ms });
    });
  });
}

function parseFlags(): { manifestPath: string; tasks: Set<TaskId> | null; concurrency: number } {
  const args = process.argv.slice(2);
  let manifestPath = DEFAULT_MANIFEST;
  let tasks: Set<TaskId> | null = null;
  let concurrency = 2;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--manifest" && args[i + 1]) manifestPath = path.resolve(args[++i]!);
    else if (args[i] === "--tasks" && args[i + 1]) {
      tasks = new Set(args[++i]!.split(",").filter((t): t is TaskId => Object.hasOwn(TASKS, t)));
    } else if (args[i] === "--concurrency" && args[i + 1]) {
      concurrency = Math.max(1, Math.min(4, Number(args[++i]) || 2));
    }
  }
  return { manifestPath, tasks, concurrency };
}

async function main(): Promise<void> {
  const { manifestPath, tasks, concurrency } = parseFlags();
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as ManifestEntry[];
  const pending = manifest.filter(
    (m) => m.agent === "codex" && (!tasks || tasks.has(m.task)) && !isDone(m),
  );

  console.log(`Queued ${pending.length} pending Codex run(s) with concurrency=${concurrency}`);
  for (let i = 0; i < pending.length; i += concurrency) {
    const batch = pending.slice(i, i + concurrency);
    console.log(`Starting batch: ${batch.map((b) => b.id).join(", ")}`);
    const results = await Promise.all(batch.map(runCodexOne));
    const failed = results.filter((r) => r.code !== 0);
    if (failed.length > 0) {
      console.warn(`Warning: failed runs in batch: ${failed.map((f) => `${f.id}(${String(f.code)})`).join(", ")}`);
    }
  }
  console.log("All queued Codex runs finished.");
}

main();
