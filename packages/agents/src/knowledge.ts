import "server-only";
import { CHATS_LICENCE, CHATS_LICENCE_TEXT, callOpenAiJson, withSkillHeader, type OpenAiClientOptions } from "@buymychat/vault";
import type { Sql } from "./db.ts";
import { HttpError } from "./auth.ts";
import { getChatsRecords, getNodes, getPreview, searchNodes } from "./store.ts";

// The paid content (Agent context 7.4): a cited answer, or the whole feature pack. Node bodies leave the server
// only through these two functions, and only paid.ts calls them, after an x402 payment is verified.
// Answer and pack shapes adapted from Tyra's PR #8 (BMC-14), moved from the local SQLite graph to the cloud store.

/** 7.11 left the answer model open; the cheap extraction model ($0.10 / $0.50 per 1M tokens) keeps an Ask well under its price. */
export const ANSWER_MODEL = "gpt-6-luna";
export const MAX_QUESTION_CHARS = 2_000;
const MAX_ANSWER_NODES = 30;
// About 25k input tokens: the most one Ask costs us, however large the listing.
const MAX_PROMPT_CHARS = 100_000;

const ANSWER_SYSTEM = `You answer technical questions strictly from the approved knowledge-graph nodes and redacted quotes provided.
- Use only facts in the nodes and quotes. Never use outside knowledge, and never invent APIs, file paths or results.
- Cite the supporting nodes inline as [node:<id>], with the exact id.
- If the nodes don't cover the question, say so in one sentence and cite nothing.
- Stay under about 250 words.`;

export const ANSWER_SCHEMA = {
  type: "object",
  properties: { answer: { type: "string" } },
  required: ["answer"],
  additionalProperties: false,
};

type PaidNode = Awaited<ReturnType<typeof getNodes>>[number];

// Always, even when the text says "synthetic" for another reason (Agent context 4, rule 1).
const labelSynthetic = (text: string, synthetic: boolean) => (synthetic ? `[Synthetic] ${text}` : text);

export async function askListing(
  sql: Sql,
  listing: string,
  question: string,
  options: { synthetic: boolean; openAi?: OpenAiClientOptions },
): Promise<Record<string, unknown>> {
  const hits = await searchNodes(sql, question, { listing, limit: MAX_ANSWER_NODES });
  // Narrow to the matches only when they fill the budget: one shared common word must not hide the rest of a small
  // listing. Best matches first, then the rest oldest first, so the budget below drops the weakest ones.
  const rank = new Map(hits.map((hit, i) => [hit.id, i]));
  const nodes = (await getNodes(sql, listing, hits.length >= MAX_ANSWER_NODES ? hits.map((hit) => hit.id) : undefined)).sort(
    (a, b) => (rank.get(a.id) ?? hits.length) - (rank.get(b.id) ?? hits.length),
  );
  const picked: PaidNode[] = [];
  let chars = 0;
  for (const node of nodes.slice(0, MAX_ANSWER_NODES)) {
    chars += node.title.length + node.body.length + node.quotes.reduce((sum, q) => sum + (q.quote?.length ?? 0), 0);
    if (picked.length > 0 && chars > MAX_PROMPT_CHARS) break;
    picked.push(node);
  }

  let reply;
  try {
    reply = await callOpenAiJson(
      {
        name: "answer",
        schema: ANSWER_SCHEMA,
        system: ANSWER_SYSTEM,
        user: JSON.stringify({
          question,
          nodes: picked.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, quotes: n.quotes.flatMap((q) => (q.quote ? [q.quote] : [])) })),
        }),
        maxTokens: 2_000,
      },
      { model: ANSWER_MODEL, maxRetries: 1, ...options.openAi },
    );
  } catch (error) {
    // OpenAI's error text can name our organization, so it stays in our log. The question is never logged.
    console.error(`ask upstream failed listing=${listing} status=${/HTTP (\d{3})/.exec(error instanceof Error ? error.message : "")?.[1] ?? "network"}`);
    throw new HttpError(503, "The answer model is busy. You were not charged; try again shortly.");
  }
  let text: unknown;
  try {
    text = reply.finishReason === "stop" && reply.content ? (JSON.parse(reply.content) as { answer?: unknown }).answer : undefined;
  } catch {
    text = undefined;
  }
  if (typeof text !== "string" || !text.trim()) {
    throw new HttpError(503, "No answer came back. You were not charged; try again.");
  }

  const answer = labelSynthetic(text.trim(), options.synthetic);
  const byId = new Map(picked.map((node) => [node.id, node]));
  // Only nodes the model was shown count as citations, so an invented id never reaches the buyer.
  const cited = [...new Set([...answer.matchAll(/\[node:([^\]\s]+)\]/g)].map((m) => m[1]!))].filter((id) => byId.has(id));
  console.log(`ask ok listing=${listing} nodes=${picked.length} cited=${cited.length} in=${reply.inputTokens} out=${reply.outputTokens}`);
  return {
    listing,
    answer,
    citations: cited.map((id) => ({ nodeId: id, type: byId.get(id)!.type, title: byId.get(id)!.title })),
    tokens: { input: reply.inputTokens, output: reply.outputTokens },
    synthetic: options.synthetic,
  };
}

const PACK_SECTIONS: Array<[heading: string, types: string[]]> = [
  ["Decisions", ["decision"]],
  ["Dead ends", ["dead_end"]],
  ["Fixes", ["fix", "problem"]],
  ["Files and libraries", ["file", "library"]],
  ["Commits", ["commit"]],
];

export async function packListing(
  sql: Sql,
  listing: string,
  options: { synthetic: boolean },
): Promise<Record<string, unknown>> {
  const [preview, nodes] = await Promise.all([getPreview(sql, listing), getNodes(sql, listing)]);
  if (!preview) throw new HttpError(404, `${listing} is not published`);
  const root = nodes.find((n) => n.id === preview.feature.featureId);
  const feature = { id: preview.feature.featureId, title: preview.feature.title ?? root?.title ?? listing, body: root?.body ?? "", synthetic: options.synthetic };
  // Every quote cites its chat (Agent context 6).
  const excerpts = nodes.flatMap((n) => n.quotes.flatMap((q) => (q.quote ? [{ nodeId: n.id, chatHash: q.chatHash, text: q.quote }] : [])));

  const lines = [`# ${labelSynthetic(feature.title, options.synthetic)}`, ""];
  if (options.synthetic) lines.push("> **[SYNTHETIC]** Built from synthetic demo chats.", "");
  lines.push(`Source: \`${listing}\``, "");
  if (feature.body.trim()) lines.push(feature.body.trim(), "");
  for (const [heading, types] of PACK_SECTIONS) {
    const items = nodes.filter((n) => types.includes(n.type));
    if (items.length === 0) continue;
    lines.push(`## ${heading}`, "", ...items.map((n) => `- **${n.title}** [node:${n.id}]${n.body.trim() ? ` ${n.body.trim().replace(/\s+/g, " ")}` : ""}`), "");
  }
  if (excerpts.length > 0) {
    lines.push("## Quotes", "", ...excerpts.map((e) => `- [node:${e.nodeId}] (chat ${e.chatHash}) ${JSON.stringify(e.text)}`), "");
  }

  console.log(`pack ok listing=${listing} nodes=${nodes.length}`);
  return {
    listing,
    feature,
    nodes: nodes.map(({ quotes: _quotes, ...node }) => node),
    edges: preview.edges,
    excerpts,
    // The skill header and the third-party notice (BMC-77) wrap the body; the body itself is unchanged.
    markdown: withSkillHeader(`${lines.join("\n").trimEnd()}\n`, { listing, title: feature.title, synthetic: options.synthetic }),
    synthetic: options.synthetic,
  };
}

/**
 * Paid: every chat on sale with the listing (Agent context 7.14), one record per JSONL line, plus the licence. The
 * buyer writes the file as records.map(JSON.stringify).join(newline). Records leave the server only through here.
 */
export async function chatsListing(sql: Sql, listing: string, options: { synthetic: boolean }): Promise<Record<string, unknown>> {
  const records = await getChatsRecords(sql, listing);
  if (records.length === 0) throw new HttpError(404, `${listing} doesn't sell Chats`);
  const count = records.filter((record) => !record.sidechain).length;
  console.log(`chats ok listing=${listing} chats=${count} records=${records.length}`);
  return {
    listing,
    licence: CHATS_LICENCE,
    licenceText: CHATS_LICENCE_TEXT,
    count,
    records,
    synthetic: options.synthetic || records.some((record) => record.synthetic),
  };
}
