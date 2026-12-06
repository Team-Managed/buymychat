// Light syntax colours for the copy boxes (BMC-94): a shell command or an MCP call split into plain text, strings,
// flags, and the command or function it starts with. Nothing is added or dropped, so the pieces rejoin to the input.
const TOKENS = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|((?<=^|\s)--?[A-Za-z][\w-]*)|(^[a-z][\w-]*)/g;
const KINDS = ["str", "flag", "cmd"] as const;

export type Token = { text: string; kind?: (typeof KINDS)[number] };

export function tokens(command: string): Token[] {
  const parts: Token[] = [];
  let last = 0;
  for (const match of command.matchAll(TOKENS)) {
    if (match.index > last) parts.push({ text: command.slice(last, match.index) });
    parts.push({ text: match[0], kind: KINDS[match.slice(1).findIndex(Boolean)] });
    last = match.index + match[0].length;
  }
  if (last < command.length) parts.push({ text: command.slice(last) });
  return parts;
}
