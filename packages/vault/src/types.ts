export type TurnUsage = {
  input: number;
  output: number;
};

export type Turn = {
  id: string;
  parentId: string | null;
  chatHash: string;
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

export type ChatMetadata = {
  sessionId: string;
  chatHash: string;
  projectId?: string;
  title?: string;
  summary?: string;
  createTime?: string;
  updateTime?: string;
  parentConversationId?: string;
  rootConversationId?: string;
  transcriptPath: string;
  /** The coding agent. Antigravity is `local-agent` here (its chats hash as `antigravity`). */
  source: "local-agent" | "claude-code" | "codex";
  synthetic: boolean;
};

export type ParsedChat = {
  meta: ChatMetadata;
  turns: Turn[];
};

export type NodeType =
  | "listing"
  | "chat"
  | "decision"
  | "dead_end"
  | "fix"
  | "problem"
  | "file"
  | "library"
  | "commit";

export type NodeStatus = "proposed" | "approved" | "rejected";

export type EdgeType =
  | "BUILT_IN"
  | "CONTINUES"
  | "DECIDED_FOR"
  | "FAILED_IN"
  | "SOLVES"
  | "TOUCHES"
  | "DEPENDS_ON"
  | "SHIPPED_AS";

export type GraphNode = {
  id: string;
  type: NodeType;
  title: string;
  body: string;
  status: NodeStatus;
  synthetic: boolean;
  data: Record<string, unknown>;
  createdAt: string;
};

export type GraphEdge = {
  src: string;
  dst: string;
  type: EdgeType;
};

export type ProvenanceRow = {
  nodeId: string;
  chatHash: string;
  messageId: string;
  quote: string | null;
};

export type GraphSearchHit = GraphNode & {
  rank: number;
  provenance: ProvenanceRow[];
};

export type ExtractionUsage = {
  inputTokens: number;
  outputTokens: number;
  chunks: number;
};
