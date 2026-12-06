import { PartnerLogo, type PartnerName } from "./PartnerLogo";

/** The coding agents a chat can come from, as the store names them (BMC-78, BMC-94), with the shared logos. */
export const CODING_AGENTS: Record<string, { name: string; logo: PartnerName }> = {
  "claude-code": { name: "Claude Code", logo: "claude" },
  codex: { name: "Codex", logo: "codex" },
  antigravity: { name: "Antigravity", logo: "antigravity" },
  "local-agent": { name: "Antigravity", logo: "antigravity" }, // Antigravity's old id
};

/**
 * The agents whose chats a listing comes from (BMC-94): one logo, or several overlapping like an avatar group. With
 * `named`, their names follow the logos; without, the group carries them as its accessible name.
 */
export function AgentAvatars({ agents, size = 24, named = false }: { agents: string[]; size?: number; named?: boolean }) {
  // Sellers write a chat's source, so only our own keys count, never inherited ones such as "constructor".
  const known = agents
    .flatMap((id) => (Object.hasOwn(CODING_AGENTS, id) ? [CODING_AGENTS[id]!] : []))
    .filter((agent, index, all) => all.findIndex((other) => other.name === agent.name) === index);
  if (known.length === 0) return null;
  const names = known.map((agent) => agent.name).join(", ");
  return (
    <span className="agent-avatars" title={names} {...(named ? {} : { role: "img", "aria-label": `Chats from ${names}` })}>
      <span className="agent-avatars-stack" aria-hidden="true">
        {known.map((agent) => (
          <span key={agent.name} className="agent-avatar" style={{ width: size, height: size }}>
            <PartnerLogo name={agent.logo} size={Math.round(size * 0.62)} decorative />
          </span>
        ))}
      </span>
      {named ? <span>{names}</span> : null}
    </span>
  );
}
