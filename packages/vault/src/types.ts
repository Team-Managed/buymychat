export type TurnUsage = {
  input: number;
  output: number;
};

export type Turn = {
  id: string;
  parentId: string | null;
  sessionHash: string;
  role: "user" | "assistant" | "tool_result";
  text: string;
  toolName?: string;
  toolInput?: unknown;
  timestamp: string;
  gitBranch?: string;
  cwdRel?: string;
  isSidechain?: boolean;
  synthetic?: boolean;
  usage?: TurnUsage;
};

export type RedactionKind =
  | "email"
  | "path"
  | "secret"
  | "account_id"
  | "dropped_tool_result"
  | "manual";

export type RedactionSpan = {
  turnId: string;
  start: number;
  end: number;
  kind: RedactionKind;
  reason: string;
};

export type ManualRedactionRule = {
  turnId?: string;
  pattern: string;
  reason: string;
};

export type RedactionResult = {
  turns: Turn[];
  spans: RedactionSpan[];
};

export type SessionMetadata = {
  sessionId: string;
  sessionHash: string;
  projectId?: string;
  title?: string;
  summary?: string;
  createTime?: string;
  updateTime?: string;
  parentConversationId?: string;
  rootConversationId?: string;
  transcriptPath: string;
  source: "local-agent" | "claude-code";
  synthetic: boolean;
};

export type ParsedSession = {
  meta: SessionMetadata;
  turns: Turn[];
};
