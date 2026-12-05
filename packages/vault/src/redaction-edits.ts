import type { Turn } from "./types.ts";

// The seller's own changes to a redacted chat, made in a review UI (the web's /sell today): put a marker back when
// redaction removed something public, or remove more text by hand. Browser-safe, so every client can use it.

/** Strings to remove too, and markers (by turn and position in its redacted text) to put back. */
export type RedactionEdits = { added: string[]; restored: Array<{ turnId: string; index: number }> };

const MARKER = /\[(?:REDACTED|DROPPED):[a-z_]+\]/g;
export const MANUAL_MARKER = "[REDACTED:manual]";

/** Every marker in a redacted text, in order. */
export function redactionMarkers(text: string): Array<{ marker: string; start: number; end: number }> {
  return [...text.matchAll(MARKER)].map((m) => ({ marker: m[0], start: m.index, end: m.index + m[0].length }));
}

/**
 * The raw text behind each marker of a redacted text, found by lining up the text between markers with the raw text.
 * null where it can't be told for sure, for example after a path that was rewritten instead of marked.
 */
export function markerOriginals(raw: string, redacted: string): Array<string | null> {
  const markers = redactionMarkers(redacted);
  const literals = redacted.split(MARKER);
  const out: Array<string | null> = markers.map(() => null);
  if (!raw.startsWith(literals[0]!)) return out;
  let pos = literals[0]!.length;
  for (let i = 0; i < markers.length; i += 1) {
    const next = literals[i + 1]!;
    const last = i === markers.length - 1;
    let end: number;
    if (last) {
      if (!raw.endsWith(next)) return out;
      end = raw.length - next.length;
    } else {
      // Two markers side by side leave nothing to line up between them.
      if (!next) return out;
      end = raw.indexOf(next, pos + 1);
    }
    if (end <= pos) return out;
    out[i] = raw.slice(pos, end);
    pos = end + next.length;
  }
  return out;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mapStrings(value: unknown, map: (text: string) => string): unknown {
  if (typeof value === "string") return map(value);
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, map));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapStrings(item, map)]));
  }
  return value;
}

/**
 * Applies the seller's edits to redacted turns. Restores come first, on the markers as redaction left them, then every
 * added string is replaced in the text and tool input. Run the leak scanner on the result: a restored secret is caught there.
 */
export function applyRedactionEdits(redacted: Turn[], raw: Turn[], edits: RedactionEdits): Turn[] {
  const rawById = new Map(raw.map((turn) => [turn.id, turn]));
  const added = edits.added.map((text) => text.trim()).filter((text) => text.length > 1);
  const addRe = added.length ? new RegExp(added.map(escapeRegExp).join("|"), "g") : null;
  const redactMore = (text: string) => (addRe ? text.replace(addRe, MANUAL_MARKER) : text);

  return redacted.map((turn) => {
    let text = turn.text;
    const restore = new Set(edits.restored.filter((r) => r.turnId === turn.id).map((r) => r.index));
    const original = rawById.get(turn.id)?.text;
    if (restore.size && original !== undefined) {
      const originals = markerOriginals(original, text);
      const markers = redactionMarkers(text);
      // Right to left, so earlier offsets stay valid.
      for (let i = markers.length - 1; i >= 0; i -= 1) {
        const value = originals[i];
        if (restore.has(i) && value != null) text = text.slice(0, markers[i]!.start) + value + text.slice(markers[i]!.end);
      }
    }
    if (!addRe) return text === turn.text ? turn : { ...turn, text };
    return {
      ...turn,
      text: redactMore(text),
      ...(turn.toolInput !== undefined ? { toolInput: mapStrings(turn.toolInput, redactMore) } : {}),
    };
  });
}
