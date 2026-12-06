import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { installPack, type CodingAgent } from "../../packages/vault/src/pack-install.ts";
import { TASKS, type AgentKind, type Condition, type ManifestEntry, type TaskId } from "./tasks.ts";

// Prepares isolated Cold and Pack workspaces for BMC-32 across Tasks 1-3 and replicates.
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
const DEFAULT_RUNS_DIR = path.join(REPO_ROOT, "benchmarks", "bmc-32", "runs");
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

function runDirName(task: TaskId, agent: AgentKind, condition: Condition, rep: number): string {
  // Keep original run names for Task 1 rep 1 so completed codex-cold/codex-pack telemetry stays intact.
  if (task === "task1" && rep === 1) {
    return `${agent === "antigravity" ? "ag" : "codex"}-${condition}`;
  }
  if (agent === "antigravity" && rep === 1) {
    return `${task}-ag-${condition}`;
  }
  return `${task}-${agent}-${condition}-${rep}`;
}

function prepareWorkspace(
  starterDir: string,
  targetDir: string,
  templateModules: string,
  pack: BoughtPack,
  agent?: CodingAgent,
  force = false,
): { created: boolean; packSlug?: string } {
  if (!force && fs.existsSync(path.join(targetDir, ".git"))) {
    return { created: false };
  }
  fs.rmSync(targetDir, { recursive: true, force: true });
  copyDir(starterDir, targetDir);
  fs.cpSync(templateModules, path.join(targetDir, "node_modules"), { recursive: true });

  let packSlug: string | undefined;
  if (agent) {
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
      agent,
    );
    packSlug = path.basename(installed.file, ".md");
    console.log(`Installed ${agent} Pack at ${installed.file}`);
  }

  fs.writeFileSync(path.join(targetDir, ".gitignore"), "node_modules/\n");
  run("git", ["init", "-q"], targetDir);
  run("git", ["config", "user.name", "Benchmark"], targetDir);
  run("git", ["config", "user.email", "benchmark@local"], targetDir);
  run("git", ["add", "."], targetDir);
  run("git", ["commit", "-q", "-m", "starter"], targetDir);
  return { created: true, packSlug };
}

function parseFlags(): { outRoot: string; tasks: TaskId[]; reps: number; agents: AgentKind[]; force: boolean } {
  const args = process.argv.slice(2);
  let outRoot = DEFAULT_RUNS_DIR;
  let tasks: TaskId[] = Object.keys(TASKS) as TaskId[];
  let reps = 3;
  let agents: AgentKind[] = ["codex"];
  let force = false;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--tasks" && args[i + 1]) {
      tasks = args[++i].split(",").filter((t): t is TaskId => Object.hasOwn(TASKS, t));
    } else if (a === "--reps" && args[i + 1]) {
      reps = Math.max(1, Number(args[++i]) || 1);
    } else if (a === "--agents" && args[i + 1]) {
      const parsed = args[++i]
        .split(",")
        .filter((x): x is AgentKind => x === "codex" || x === "antigravity");
      if (parsed.length > 0) agents = parsed;
    } else if (a === "--force") {
      force = true;
    } else if (!a.startsWith("--")) {
      outRoot = path.resolve(a);
    }
  }
  return { outRoot, tasks, reps, agents, force };
}

function main(): void {
  const { outRoot, tasks, reps, agents, force } = parseFlags();
  const pack = readPack();
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, "prompts.json"), JSON.stringify(TASKS, null, 2));

  const manifest: ManifestEntry[] = [];

  for (const taskId of tasks) {
    const spec = TASKS[taskId];
    const starterDir = path.join(REPO_ROOT, spec.starterRelDir);
    const templateDir =
      taskId === "task1"
        ? path.join(outRoot, "_template")
        : path.join(outRoot, `_template-${taskId}`);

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
    for (const agent of agents) {
      const agentReps = agent === "codex" ? reps : 1;
      for (let rep = 1; rep <= agentReps; rep++) {
        for (const condition of ["cold", "pack"] as const) {
          const name = runDirName(taskId, agent, condition, rep);
          const dir = path.join(outRoot, name);
          const prep = prepareWorkspace(
            starterDir,
            dir,
            templateModules,
            pack,
            condition === "pack" ? agent : undefined,
            force,
          );
          console.log(`${prep.created ? "Ready" : "Preserved"}: ${dir}`);
          manifest.push({
            id: name,
            task: taskId,
            agent,
            condition,
            rep,
            dir,
            ...(agent === "codex"
              ? {
                  eventsPath: path.join(DATA_DIR, `${name}.events.jsonl`),
                  logPath: path.join(DATA_DIR, `${name}.stderr.log`),
                }
              : {}),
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
  }

  fs.writeFileSync(path.join(DATA_DIR, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`Wrote manifest (${manifest.length} entries) to ${path.join(DATA_DIR, "manifest.json")}`);
}

main();
