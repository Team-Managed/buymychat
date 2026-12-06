export function TxLink({ txId, network = 'testnet' }: { txId: string; network?: 'mainnet' | 'testnet' | 'previewnet' }) {
  const base = 'https://hashscan.io/' + network;
  const shortId = txId.length > 24 ? txId.slice(0, 12) + '…' + txId.slice(-8) : txId;

  return (
    <a className="ui-mono-link" href={base + '/transaction/' + encodeURIComponent(txId)} target="_blank" rel="noreferrer">
      {shortId}<span className="sr-only"> on HashScan ({network})</span>
    </a>
  );
}

export function Price({ usd, token = 'USD' }: { usd: number; token?: string }) {
  const value = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(usd);

  return (
    <span className="ui-price">
      <span className="sr-only">Price </span>
      {token === 'USD' ? '$' : ''}{value}<span className="ui-unit"> {token}</span>
    </span>
  );
}

export function SyntheticBadge() {
  return (
    <span className="ui-synthetic" aria-label="Synthetic demo data">
      <span aria-hidden="true">◆</span> Synthetic
    </span>
  );
}

const nodeStyles: Record<string, string> = {
  decision: 'decision',
  dead_end: 'dead-end',
  fix: 'fix',
  file: 'file',
  library: 'library',
  commit: 'commit',
  feature: 'feature',
  listing: 'feature',
  chat: 'chat',
  problem: 'problem',
};

const nodeLabels: Record<string, string> = {
  decision: 'Decision',
  dead_end: 'Dead end',
  fix: 'Fix',
  file: 'File',
  library: 'Library',
  commit: 'Commit',
  // The listing's top node: type `feature` until BMC-79 renames it `listing`. The UI never says feature (§9).
  feature: 'Listing',
  listing: 'Listing',
  chat: 'Chat',
  problem: 'Problem',
};

const nodeMarks: Record<string, string> = {
  decision: '◆',
  dead_end: '×',
  fix: '✓',
  file: '□',
  library: '⌘',
  commit: '▤',
  feature: '◇',
  listing: '◇',
  chat: '◷',
  problem: '!',
};

export function NodeTypeChip({ type }: { type: string }) {
  const key = nodeStyles[type] ? type : 'listing';

  return (
    <span className={'ui-node-chip ui-node-chip--' + nodeStyles[key]}>
      <span className="ui-node-mark" aria-hidden="true">{nodeMarks[key]}</span>
      {nodeLabels[key]}
    </span>
  );
}
