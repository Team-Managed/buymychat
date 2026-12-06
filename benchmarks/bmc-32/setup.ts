import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { installPack } from "../../packages/vault/src/pack-install.ts";
import { RUNS_DIR, TASKS, type Condition, type ManifestEntry, type TaskId } from "./tasks.ts";

// Prepares isolated Cold and Pack workspaces for BMC-32 in RUNS_DIR (outside the repo; set BMC32_RUNS_DIR to move it).
// Preserves existing run directories unless --force is passed so finished telemetry is never overwritten.

type BoughtPack = {
  listing: string;
  feature?: { title?: string };
  title?: string;
  synthetic?: boolean;
  markdown: string;
};

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const PACK_JSON_PATH = path.join(REPO_ROOT, "data", "bmc-32", "pack.json");
const DATA_DIR = path.join(REPO_ROOT, "data", "bmc-32");
const NPM = process.platform === "win32" ? "npm.cmd" : "npm";

function run(cmd: string, args: string[], cwd: string): void {
  if (process.platform === "win32" && cmd.endsWith(".cmd")) {
    execFileSync(`${cmd} ${args.join(" ")}`, { cwd, stdio: "inherit", shell: true });
    return;
  }
  execFileSync(cmd, args, { cwd, stdio: "inherit" });
}

function copyDir(src: string, dst: string): void {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const from = path.join(src, entry.name);
    const to = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(from, to);
    else fs.copyFileSync(from, to);
  }
}

function readPack(): BoughtPack {
  if (!fs.existsSync(PACK_JSON_PATH)) {
    throw new Error(`Missing bought pack JSON at ${PACK_JSON_PATH}`);
  }
  return JSON.parse(fs.readFileSync(PACK_JSON_PATH, "utf8")) as BoughtPack;
}

function runDirName(task: TaskId, condition: Condition, rep: number): string {
  // Keep original run names for Task 1 rep 1 so completed codex-cold/codex-pack telemetry stays intact.
  if (task === "task1" && rep === 1) return `codex-${condition}`;
  return `${task}-codex-${condition}-${rep}`;
}

function prepareWorkspace(
  starterDir: string,
  targetDir: string,
  templateModules: string,
  pack: BoughtPack,
  installPackCopy: boolean,
  force = false,
): { created: boolean; packSlug?: string } {
  if (!force && fs.existsSync(path.join(targetDir, ".git"))) {
    return { created: false };
  }
  fs.rmSync(targetDir, { recursive: true, force: true });
  copyDir(starterDir, targetDir);
  fs.cpSync(templateModules, path.join(targetDir, "node_modules"), { recursive: true });

  let packSlug: string | undefined;
  if (installPackCopy) {
    const title = pack.title ?? pack.feature?.title ?? pack.listing;
    const installed = installPack(
      targetDir,
      {
        listing: pack.listing,
        title,
        synthetic: pack.synthetic === true,
        markdown: pack.markdown,
        json: pack,
      },
      "codex",
    );
    packSlug = path.basename(installed.file, ".md");
    console.log(`Installed codex Pack at ${installed.file}`);
  }

  fs.writeFileSync(path.join(targetDir, ".gitignore"), "node_modules/\n");
  run("git", ["init", "-q"], targetDir);
  run("git", ["config", "user.name", "Benchmark"], targetDir);
  run("git", ["config", "user.email", "benchmark@local"], targetDir);
  run("git", ["add", "."], targetDir);
  run("git", ["commit", "-q", "-m", "starter"], targetDir);
  return { created: true, packSlug };
}

function parseFlags(): { tasks: TaskId[]; reps: number; force: boolean } {
  const args = process.argv.slice(2);
  let tasks: TaskId[] = Object.keys(TASKS) as TaskId[];
  let reps = 3;
  let force = false;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--tasks" && args[i + 1]) {
      tasks = args[++i].split(",").filter((t): t is TaskId => Object.hasOwn(TASKS, t));
    } else if (a === "--reps" && args[i + 1]) {
      reps = Math.max(1, Number(args[++i]) || 1);
    } else if (a === "--force") {
      force = true;
    }
  }
  return { tasks, reps, force };
}

function main(): void {
  const { tasks, reps, force } = parseFlags();
  const pack = readPack();
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, "prompts.json"), JSON.stringify(TASKS, null, 2));

  const manifest: ManifestEntry[] = [];

  for (const taskId of tasks) {
    const spec = TASKS[taskId];
    const starterDir = path.join(REPO_ROOT, spec.starterRelDir);
    const templateDir = spec.templateDir;

    if (force || !fs.existsSync(path.join(templateDir, "node_modules"))) {
      fs.rmSync(templateDir, { recursive: true, force: true });
      copyDir(starterDir, templateDir);
      console.log(`Installing ${taskId} devDependencies in ${templateDir}...`);
      run(NPM, ["install", "--no-audit", "--no-fund"], templateDir);
      run(NPM, ["run", "typecheck"], templateDir);
      run(NPM, ["test"], templateDir);
    }
    const templateModules = path.join(templateDir, "node_modules");

    // Interleave Cold and Pack pairs per replicate to avoid temporal ordering bias.
    for (let rep = 1; rep <= reps; rep++) {
      for (const condition of ["cold", "pack"] as const) {
        const name = runDirName(taskId, condition, rep);
        const dir = path.join(RUNS_DIR, name);
        const prep = prepareWorkspace(starterDir, dir, templateModules, pack, condition === "pack", force);
        console.log(`${prep.created ? "Ready" : "Preserved"}: ${dir}`);
        manifest.push({
          id: name,
          task: taskId,
          agent: "codex",
          condition,
          rep,
          dir,
          eventsPath: path.join(DATA_DIR, `${name}.events.jsonl`),
          logPath: path.join(DATA_DIR, `${name}.stderr.log`),
          prompt: spec.prompt,
          promptSha256: spec.promptSha256,
          packInstalled: condition === "pack",
          ...(condition === "pack"
            ? { packSlug: prep.packSlug ?? "x402-hedera-blocky402-kunal-buymychat-eth" }
            : {}),
        });
      }
    }
  }

  fs.writeFileSync(path.join(DATA_DIR, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`Wrote manifest (${manifest.length} entries) to ${path.join(DATA_DIR, "manifest.json")}`);
}

main();
