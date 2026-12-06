import fs from "node:fs";
import path from "node:path";
import { confirm, intro, isCancel, log, multiselect, note, outro, select, spinner, text } from "@clack/prompts";
import { DEFAULT_GRAPH_DB_REL, discoverClaudeCodeChats, listListingReviews, openGraphDb, proposedNodes, setReviewStatus } from "@buymychat/vault";
import { runCli } from "@buymychat/vault/cli";
import { cliWords, createSession, defaultContext, priceArgv, safe, type Context } from "./commands.ts";
import { dim, mint, name as ens } from "./ui.ts";

// `buymychat` with no command (BMC-64, Kunal Dec 6): one interactive menu for onboarding, selling, buying and history.
// Each step runs the same code as its subcommand, so the TUI and scripts never disagree.

class Back extends Error {}

/** A prompt's answer, or back to the menu when the user presses Esc or Ctrl+C. */
async function ask<T>(prompt: Promise<T>): Promise<Exclude<T, symbol>> {
  const answer = await prompt;
  if (isCancel(answer)) throw new Back();
  return answer as Exclude<T, symbol>;
}

/** Runs a vault command, which prints JSON, and returns that JSON. Other lines it logs (the MetaMask link) show as they come. */
async function vault(argv: string[], onLine: (line: string) => void = (line) => log.message(dim(line))): Promise<Record<string, unknown>> {
  const out: string[] = [];
  const original = console.log;
  console.log = (...args: unknown[]) => {
    const line = args.map(String).join(" ");
    if (out.length || line.startsWith("{")) out.push(line);
    else onLine(line);
  };
  let code: number;
  try {
    code = await runCli(argv);
  } finally {
    console.log = original;
  }
  if (code !== 0) throw new Error(`buymychat ${argv[0]} didn't finish. The reason is above.`);
  return out.length ? (JSON.parse(out.join("\n")) as Record<string, unknown>) : {};
}

const validLabel = (value: string | undefined) => (/^[a-z0-9][a-z0-9-]{2,62}$/.test(value ?? "") ? undefined : "3 or more lowercase letters, digits and hyphens, like x402-payments.");

export async function runTui(base: Context = defaultContext()): Promise<number> {
  const printed: string[] = [];
  const ctx: Context = { ...base, print: (line) => printed.push(line), confirm: (question) => ask(confirm({ message: question, initialValue: false })) };
  const session = createSession(ctx); // one spend cap for the whole TUI session
  const repoRoot = process.cwd();

  /** Runs a session command and shows what it printed. */
  async function show(argv: string[], title?: string) {
    printed.length = 0;
    await session.run(argv);
    note(printed.join("\n"), title);
  }
  function drafts() {
    const db = openGraphDb(DEFAULT_GRAPH_DB_REL, repoRoot);
    try {
      return listListingReviews(db);
    } finally {
      db.close();
    }
  }
  async function pickDraft(message: string): Promise<string> {
    const listings = fs.existsSync(path.join(repoRoot, DEFAULT_GRAPH_DB_REL)) ? drafts() : [];
    if (!listings.length) throw new Error("No listings in this folder yet. Import chats into one first.");
    return ask(select({ message, options: listings.map((l) => ({ value: l.label, label: `${l.label}  ${dim(l.title)}`, hint: `${l.proposed} to review, ${l.approved} approved, ${l.rejected} rejected${l.synthetic ? ", synthetic" : ""}` })) }));
  }

  async function pickPublished(message: string): Promise<string> {
    printed.length = 0;
    await session.run(["listings", "--json"]);
    const listings = (JSON.parse(printed.join("\n")).listings ?? []) as Array<Record<string, unknown>>;
    if (!listings.length) throw new Error("You have no published listings yet.");
    return ask(select({ message, options: listings.map((l) => ({ value: String(l.listing), label: `${ens(safe(String(l.listing)))}  ${dim(safe(String(l.title ?? "")))}` })) }));
  }
  /** Each product's USD price as --ask/--pack/--chats flags. Empty means not for sale. */
  async function askPrices(current: Partial<Record<"ask" | "pack" | "chats", string>>): Promise<string[]> {
    const flags: string[] = [];
    for (const [product, label] of [["ask", "Ask, one answer"], ["pack", "Pack, every node"], ["chats", "Chats, the full chats"]] as const) {
      const usd = (await ask(text({ message: `${label}: price in USD (empty: not for sale)`, initialValue: current[product] ?? "", validate: (v) => (!v || /^\d{1,9}(\.\d{1,8})?$/.test(v) ? undefined : "A USD amount like 0.25, or empty.") }))) ?? "";
      flags.push(`--${product}`, usd);
    }
    return flags;
  }
  const chunk = (flags: string[]) => flags.flatMap((flag, i) => (i % 2 ? [] : [[flag.slice(2), flags[i + 1]!] as const]));

  const flows: Record<string, () => Promise<void>> = {
    async connect() {
      // A name is needed only to sell (BMC-90); a wallet that already has one gets it back from the API.
      const how = await ask(select({
        message: "Your name",
        options: [
          { value: "none", label: "No name for now", hint: "enough to buy; your wallet's name is used if it has one" },
          { value: "claim", label: "Claim a free <label>.buymychat.eth", hint: "needed to sell; one signature, no fee" },
          { value: "name", label: "I already have one" },
        ],
      }));
      const argv =
        how === "none"
          ? ["connect"]
          : how === "claim"
            ? ["connect", "--claim", await ask(text({ message: "Label", placeholder: "alice", validate: (v) => (/^[a-z0-9-]{3,32}$/.test(v ?? "") ? undefined : "3 to 32 lowercase letters, digits and hyphens.") }))]
            : ["connect", "--name", await ask(text({ message: "Your name", placeholder: "alice.buymychat.eth" }))];
      log.step("A page opens in your browser. Do each step there with MetaMask. Claiming a name takes about 30 seconds; funding the pocket is only for buying.");
      const done = await vault(argv, (line) => log.message(mint(line)));
      note(`Name    ${done.name ? ens(String(done.name)) : dim("none yet (needed only to sell)")}\nDevice  ${done.device}\nPocket  ${done.pocket ?? dim("not funded (needed only to buy)")}`, "Connected");
    },
    async status() {
      const s = await vault(["status"]);
      note(`Name    ${s.name ? ens(String(s.name)) : dim("none yet (needed only to sell)")}\nPocket  ${s.pocket ?? "none yet"}  ${ens(`${s.balanceHbar ?? 0} HBAR`)}\n${dim(String(s.hashscan ?? ""))}`, "This device");
    },
    // An approved device that skipped funding (BMC-90) opens the same page again, for its own name or none.
    async fund() {
      const name = ctx.device()?.name;
      log.step("A page opens in your browser: approve again, then fund the pocket in MetaMask.");
      const done = await vault(name ? ["connect", "--name", name] : ["connect"], (line) => log.message(mint(line)));
      note(`Pocket  ${done.pocket ?? dim("not funded")}`, "This device");
    },
    async topup() {
      const hbar = await ask(text({ message: "HBAR to move from your wallet's budget into the pocket", placeholder: "5", validate: (v) => (Number(v) > 0 ? undefined : "A number of HBAR, like 5.") }));
      const s = spinner();
      s.start("Topping up on Hedera");
      const done = await vault(["topup", hbar]).finally(() => s.stop("Done"));
      note(`Budget left ${done.budgetLeftHbar} HBAR\n${dim(String(done.hashscan))}`, `Topped up ${hbar} HBAR`);
    },
    async disconnect() {
      if (!(await ask(confirm({ message: "Return the pocket's HBAR to your wallet and remove this device?", initialValue: false })))) return;
      const done = await vault(["disconnect"]);
      note(`Returned ${done.returnedHbar ?? 0} HBAR\n${dim(String(done.hashscan ?? ""))}`, "Disconnected");
    },
    async balance() {
      await show(["balance"], "Pocket");
    },
    async import() {
      const found = discoverClaudeCodeChats({ repoRoot });
      if (!found.chats.length) throw new Error("No chats from this repo to import.");
      const chats = found.chats
        .map((chat) => ({ chat, stat: fs.statSync(chat.transcriptPath) }))
        .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);
      const files = await ask(
        multiselect({
          message: "Which chats? (space to pick, enter to go on)",
          options: chats.map(({ chat, stat }) => ({ value: chat.transcriptPath, label: `${stat.mtime.toISOString().slice(0, 16).replace("T", " ")}  ${chat.sessionId.slice(0, 8)}`, hint: `${Math.round(stat.size / 1024)} KB` })),
          required: true,
        }),
      );
      const listing = await ask(text({ message: "Listing label: its name becomes <label>.<your-name>", placeholder: "x402-payments", validate: validLabel }));
      const title = await ask(text({ message: "Title, for a new listing (empty keeps the current one)", placeholder: "x402 payments on Hedera" }));
      const s = spinner();
      s.start(`Redacting on this computer, then extracting nodes from ${files.length} chat(s). This calls the model and can take a few minutes`);
      const done = await vault(["import", "--listing", listing, ...(title?.trim() ? ["--title", title.trim()] : []), ...files.flatMap((f) => ["--file", f])], (line) => s.message(line)).finally(() => s.stop("Import finished"));
      const totals = done.totals as Record<string, number>;
      note(`${done.chatCount} chat(s), ${totals.nodes} nodes, ${totals.totalTokens} tokens\nNext: review the listing, then publish it.`, `Imported into ${listing}`);
    },
    async review() {
      const listing = await pickDraft("Which listing?");
      const db = openGraphDb(DEFAULT_GRAPH_DB_REL, repoRoot);
      try {
        const items = proposedNodes(db, listing);
        if (!items.length) log.info("Nothing left to review in this listing.");
        for (const [index, { node, quotes, leaks }] of items.entries()) {
          // Chat text can hold escape codes from tool output, so it shows escaped, as in the vault's review.
          note([safe(node.body), ...quotes.map((q) => dim(`> ${safe(q.quote ?? "")}`)), ...(leaks.length ? [`The leak scanner still finds: ${leaks.join("; ")}`] : [])].filter(Boolean).join("\n\n"), `[${index + 1}/${items.length}] ${node.type}: ${safe(node.title)}${node.synthetic ? " [Synthetic]" : ""}`);
          const action = await ask(select({ message: "This node", options: [...(leaks.length ? [] : [{ value: "approved", label: "Approve" }]), { value: "rejected", label: "Reject" }, { value: "skip", label: "Skip" }, { value: "stop", label: "Stop reviewing" }] }));
          if (action === "stop") break;
          if (action !== "skip") setReviewStatus(db, listing, node.id, action as "approved" | "rejected");
        }
        const left = proposedNodes(db, listing).length;
        log.success(`${left} node(s) still to review in ${listing}.`);
      } finally {
        db.close();
      }
    },
    async publish() {
      const listing = await pickDraft("Which listing?");
      const project = (await ask(text({ message: "Project (optional): a label under your name or a whole name. You must be one of its members", placeholder: "empty for none" }))) ?? "";
      const prices = await askPrices({});
      const github = (await ask(text({ message: "GitHub repo (optional)", placeholder: "owner/repo" }))) ?? "";
      log.step("After our API takes the listing, a page opens for MetaMask to write its ENS records on Sepolia.");
      const flags = [...(project.trim() ? ["--project", project.trim()] : []), ...prices, ...(github.trim() ? ["--github", github.trim()] : [])];
      const done = await vault(["publish", listing, ...flags], (line) => log.message(mint(line)));
      note(`${ens(String(done.listing))}\n${done.nodes} nodes${done.project ? ` in ${done.project}` : ""}`, "Published");
    },
    async price() {
      const listing = await pickPublished("Which listing?");
      const current = await session.buyer.prices(listing);
      const argv = priceArgv(listing, Object.fromEntries(chunk(await askPrices(current))));
      if (!argv) return;
      log.step("A page opens for MetaMask to write the prices on Sepolia.");
      await vault(argv, (line) => log.message(mint(line)));
      log.success(`Prices of ${listing} changed.`);
    },
    async project() {
      const action = await ask(select({ message: "Projects", options: [{ value: "create", label: "Create a project under your name" }, { value: "members", label: "See or change a project's members" }] }));
      const label = await ask(text({ message: action === "create" ? "Project label" : "Project: a label under your name or a whole name", placeholder: "buymychat", validate: (v) => (v?.trim() ? undefined : "Name it.") }));
      if (action === "create") {
        const members = (await ask(text({ message: "Other members (optional), comma-separated", placeholder: "tyra.buymychat.eth" }))) ?? "";
        log.step("A page opens for MetaMask to create the project on Sepolia.");
        await show(["project", "create", label, ...(members.trim() ? ["--members", members.trim()] : [])], "Project created");
        return;
      }
      await show(["project", "members", label], "Members");
      const change = (await ask(text({ message: "Add (optional): names, comma-separated" }))) ?? "";
      const remove = (await ask(text({ message: "Remove (optional): names, comma-separated" }))) ?? "";
      if (!change.trim() && !remove.trim()) return;
      log.step("A page opens for MetaMask to write the members on Sepolia.");
      await show(["project", "members", label, ...(change.trim() ? ["--add", change.trim()] : []), ...(remove.trim() ? ["--remove", remove.trim()] : [])], "Members now");
    },
    async withdraw() {
      const listing = await pickPublished("Which listing do you want to take off sale?");
      await show(["withdraw", listing], "Withdrawn");
    },
    async listings() {
      await show(["listings"], "My listings");
    },
    async sales() {
      await show(["sales"], "My sales");
    },
    async purchases() {
      await show(["purchases"], "My purchases");
    },
    async broker() {
      const question = await ask(text({ message: "Your question", validate: (v) => (v?.trim() ? undefined : "Ask something.") }));
      log.step("The Broker finds the listings that cover it and buys an Ask from each.");
      await show(["ask", question], "The Broker's answer");
    },
    async search() {
      const query = await ask(text({ message: "Search listings", placeholder: "x402 hedera" }));
      printed.length = 0;
      await session.run(["search", query, "--json"]);
      const results = (JSON.parse(printed.join("\n")).results ?? []) as Array<Record<string, unknown>>;
      if (!results.length) return void log.warn("No listing matches. Try other words.");
      const listing = await ask(select({ message: "Pick a listing", options: results.map((r) => ({ value: String(r.listing), label: `${ens(safe(String(r.listing)))}  ${safe(String(r.title))}` })) }));
      await show(["preview", listing], "Preview");
      for (;;) {
        const action = await ask(select({ message: "Now", options: [{ value: "ask", label: "Ask a question" }, { value: "pack", label: "Buy the Pack" }, { value: "chats", label: "Buy the Chats" }, { value: "back", label: "Back to the menu" }] }));
        if (action === "back") return;
        if (action === "ask") await show(["ask", listing, await ask(text({ message: "Your question", validate: (v) => (v?.trim() ? undefined : "Ask something.") }))], "Answer");
        else await show(["buy", listing, action], "Bought");
      }
    },
  };

  intro(`${mint("buymychat")} ${dim("sell what you learned with your coding agent, and buy what others learned")}`);
  for (;;) {
    const device = ctx.device();
    // Connected means approved (BMC-90): a pocket is only for buying, a name only for selling.
    const connected = Boolean(device?.approval);
    const who = device?.name ? ens(device.name) : `${device?.approval?.owner ?? ""} ${dim("(no name yet: buying only)")}`;
    const choice = await select({
      message: connected ? `Connected as ${who}. What next?` : "Not connected yet. What next?",
      options: [
        ...(connected ? [] : [{ value: "connect", label: "Setup · Connect", hint: "MetaMask and this device; a name only to sell, a pocket only to buy" }]),
        { value: "search", label: "Buy · Search, preview, ask and buy" },
        { value: "broker", label: "Buy · Ask the Broker", hint: "one question across all listings" },
        { value: "import", label: "Sell · Import chats into a listing" },
        { value: "review", label: "Sell · Review a listing", hint: "approve or reject its nodes" },
        { value: "publish", label: "Sell · Publish a listing", hint: "with its prices and ENS records" },
        { value: "price", label: "Sell · Change prices" },
        { value: "project", label: "Sell · Projects and members" },
        { value: "withdraw", label: "Sell · Withdraw a listing" },
        { value: "listings", label: "History · My listings" },
        { value: "sales", label: "History · My sales" },
        { value: "purchases", label: "History · My purchases" },
        { value: "balance", label: "Setup · Balance" },
        { value: "status", label: "Setup · This device" },
        { value: "topup", label: "Setup · Top up" },
        ...(connected && !device?.pocket ? [{ value: "fund", label: "Setup · Fund the pocket", hint: "to buy; opens MetaMask" }] : []),
        ...(connected ? [{ value: "connect", label: device?.name ? "Setup · Connect again" : "Setup · Get a name to sell", hint: device?.name ? "after removing this device" : "claim a free <label>.buymychat.eth" }, { value: "disconnect", label: "Setup · Disconnect" }] : []),
        { value: "quit", label: "Quit" },
      ],
    });
    if (isCancel(choice) || choice === "quit") break;
    try {
      await flows[choice]!();
    } catch (error) {
      if (!(error instanceof Back)) log.error(cliWords(error instanceof Error ? error.message : String(error)));
    }
  }
  outro(dim("Bye."));
  return 0;
}
