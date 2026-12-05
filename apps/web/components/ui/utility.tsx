import type { ReactNode } from 'react';

export function StatTile({
  label,
  value,
  source,
}: {
  label: string;
  value: ReactNode;
  source: 'ENS' | 'HCS' | 'Store';
}) {
  return (
    <div className="ui-stat-tile">
      <span className="ui-stat-label">{label}</span>
      <strong className="ui-stat-value">{value}</strong>
      <span className="ui-stat-source">Source · {source}</span>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="ui-empty-state">
      <span className="ui-empty-mark" aria-hidden="true">···</span>
      <h3>{title}</h3>
      <p>{description}</p>
      {action ? <div className="ui-empty-action">{action}</div> : null}
    </div>
  );
}
