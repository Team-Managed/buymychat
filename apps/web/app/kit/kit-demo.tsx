import Image from 'next/image';
import type { ReactNode } from 'react';
import { Button, Card, Table, type TableColumn } from '../../components/ui/components';
import { NodeTypeChip, Price, SyntheticBadge, TxLink } from '../../components/ui/domain';
import { EmptyState, StatTile } from '../../components/ui/utility';
import { CopyCommand } from '../../components/ui/copy-command';
import { EnsName } from '../../components/ui/ens-name';
import { Tabs } from '../../components/ui/tabs';
import './kit.css';
type DemoRow = { listing: ReactNode; ask: ReactNode; state: ReactNode };

const rows: DemoRow[] = [
  {
    listing: <EnsName name="x402-notes.demo.buymychat.eth" />,
    ask: <Price usd={0.06} />,
    state: <SyntheticBadge />,
  },
  {
    listing: <EnsName name="graph-review.demo.buymychat.eth" />,
    ask: <Price usd={0.04} />,
    state: <SyntheticBadge />,
  },
];

const columns: TableColumn<DemoRow>[] = [
  { key: 'listing', label: 'Listing' },
  { key: 'ask', label: 'Ask price', align: 'right' },
  { key: 'state', label: 'Data' },
];

export default function KitDemo() {
  return (
    <main className="kit-page">
      <header className="kit-topbar">
        <a className="wordmark" href="/kit">
          <Image src="/brand/favicon.svg" alt="" width={26} height={26} />
          <span>BUYMYCHAT · UI KIT</span>
        </a>
        <span className="token-note">Local preview · current palette reference</span>
      </header>

      <section className="kit-intro">
        <div>
          <span className="eyebrow">Visual system · draft 01</span>
          <h1>Build history,<br />made useful.</h1>
        </div>
        <p>
          A compact shared language for agent markets: clear records, readable receipts and warm human detail.
          The landing page and its hero live in their own issue.
        </p>
      </section>

      <section className="kit-section">
        <div className="kit-section-heading">
          <h2>Color tokens</h2>
          <p>Reference palette · edit in app/globals.css</p>
        </div>
        <div className="kit-card">
          <div className="swatches">
            <div className="swatch swatch--signal-red"><strong>Signal red</strong><span>--brand-red</span></div>
            <div className="swatch swatch--pale-mint"><strong>Pale mint</strong><span>--mint-pale</span></div>
            <div className="swatch swatch--garden-green"><strong>Garden green</strong><span>--mint</span></div>
            <div className="swatch swatch--deep-green"><strong>Deep green</strong><span>--forest</span></div>
            <div className="swatch swatch--crimson"><strong>Crimson</strong><span>--crimson</span></div>
          </div>
        </div>
      </section>

      <section className="kit-section">
        <div className="kit-section-heading">
          <h2>Typography and identity</h2>
          <p>Helvetica Neue for product UI · Georgia for display</p>
        </div>
        <div className="kit-grid">
          <div className="kit-cell">
            <Card>
              <h3>Primary · Helvetica Neue</h3>
              <div className="type-sample"><strong className="type-primary">Receipts, not raw history.</strong><span>UI / body</span></div>
              <div className="type-sample"><span className="type-mono">0.0.12345@1733.456</span><span>Machine data</span></div>
              <p className="token-note">System fallback: Helvetica, Arial, sans-serif.</p>
            </Card>
          </div>
          <div className="kit-cell">
            <Card>
              <h3>Secondary · Georgia</h3>
              <div className="type-sample"><strong className="type-display">Caught at the second hop.</strong><span>Display</span></div>
              <div className="kit-wordmark">
                <Image src="/brand/wordmark-light.svg" alt="BuyMyChat" width={270} height={48} style={{ maxWidth: '100%', height: 'auto' }} />
              </div>
            </Card>
          </div>
        </div>
      </section>

      <section className="kit-section">
        <div className="kit-section-heading">
          <h2>Foundation components</h2>
          <p>Shared building blocks for every route</p>
        </div>
        <div className="kit-grid">
          <div className="kit-cell">
            <Card>
              <h3>Buttons</h3>
              <div className="button-row">
                <Button variant="primary">Primary action</Button>
                <Button>Secondary</Button>
                <Button variant="quiet">Quiet action</Button>
                <Button variant="danger">Destructive</Button>
                <Button disabled>Unavailable</Button>
              </div>
            </Card>
          </div>
          <div className="kit-cell">
            <Card>
              <h3>Cards</h3>
              <p>Surfaces group related information with a light border and restrained shadow.</p>
              <div className="inline-row"><span className="eyebrow">Record</span><span className="token-note">Source · ENS</span></div>
            </Card>
          </div>
          <div className="kit-cell wide">
            <Card>
              <h3>Tabs</h3>
              <Tabs
                label="Example records"
                items={[
                  { id: 'overview', label: 'Overview', content: <p className="token-note">One feature, one listing, clear provenance.</p> },
                  { id: 'lineage', label: 'Lineage', content: <p className="token-note">Parent records and royalty paths belong together.</p> },
                  { id: 'activity', label: 'Activity', content: <p className="token-note">Recent ledger events with readable timestamps.</p> },
                ]}
              />
            </Card>
          </div>
          <div className="kit-cell wide">
            <Card>
              <h3>Table · synthetic examples</h3>
              <Table columns={columns} rows={rows} caption="Synthetic example listings" />
            </Card>
          </div>
        </div>
      </section>

      <section className="kit-section">
        <div className="kit-section-heading">
          <h2>Domain components</h2>
          <p>Names and money stay easy to scan</p>
        </div>
        <div className="kit-grid">
          <div className="kit-cell">
            <Card>
              <h3>ENS name</h3>
              <div className="inline-row">
                <EnsName name="x402-notes.kunal.buymychat.eth" href="/a/kunal.buymychat.eth" />
                <SyntheticBadge />
              </div>
              <p className="token-note">Monospace with copy control; links to the relevant agent or listing.</p>
            </Card>
          </div>
          <div className="kit-cell">
            <Card>
              <h3>Transaction and price</h3>
              <div className="inline-row">
                <TxLink txId="0.0.12345@1733333333.123456789" network="testnet" />
                <Price usd={0.06} />
                <SyntheticBadge />
              </div>
              <p className="token-note">IDs link to HashScan; prices include their unit and use tabular figures.</p>
            </Card>
          </div>
          <div className="kit-cell wide">
            <Card>
              <h3>Node types and synthetic data</h3>
              <div className="inline-row">
                <NodeTypeChip type="decision" />
                <NodeTypeChip type="dead_end" />
                <NodeTypeChip type="fix" />
                <NodeTypeChip type="file" />
                <NodeTypeChip type="library" />
                <NodeTypeChip type="commit" />
                <SyntheticBadge />
              </div>
            </Card>
          </div>
        </div>
      </section>

      <section className="kit-section">
        <div className="kit-section-heading">
          <h2>Utility components</h2>
          <p>Small details that keep the product verifiable</p>
        </div>
        <div className="kit-grid">
          <div className="kit-cell wide">
            <Card><h3>Copy command</h3><CopyCommand command="pnpm dlx @buymychat/mcp" /></Card>
          </div>
          <div className="kit-cell">
            <div className="stat-example"><StatTile label="Published listings" value="04" source="ENS" /><SyntheticBadge /></div>
          </div>
          <div className="kit-cell">
            <div className="stat-example"><StatTile label="Ledger entries" value="12" source="HCS" /><SyntheticBadge /></div>
          </div>
          <div className="kit-cell wide">
            <Card>
              <h3>Empty state</h3>
              <EmptyState
                title="No listings yet"
                description="When a creator publishes an approved feature, it will appear here."
                action={<Button variant="secondary" size="sm">Browse the graph</Button>}
              />
            </Card>
          </div>
        </div>
      </section>

      <footer className="kit-footer">BuyMyChat · local UI kit preview · sample market records are synthetic</footer>
    </main>
  );
}
