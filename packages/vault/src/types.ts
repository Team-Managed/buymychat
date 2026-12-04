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

export type NodeType =
  | "feature"
  | "session"
  | "decision"
  | "dead_end"
  | "fix"
  | "problem"
  | "file"
  | "library"
  | "commit"
  | "pack";

export type NodeStatus = "proposed" | "approved" | "rejected";

export type EdgeType =
  | "BUILT_IN"
  | "CONTINUES"
  | "DECIDED_FOR"
  | "FAILED_IN"
  | "SOLVES"
  | "TOUCHES"
  | "DEPENDS_ON"
  | "SHIPPED_AS"
  | "DERIVED_FROM";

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
  sessionHash: string;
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
