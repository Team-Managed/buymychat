'use client';
import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';

export type TabItem = { id: string; label: string; content: ReactNode };

export function Tabs({ items, label = 'Content sections' }: { items: TabItem[]; label?: string }) {
  const [active, setActive] = useState(items[0]?.id ?? '');
  const base = useId();

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || items.length === 0) return;
    event.preventDefault();
    const current = items.findIndex((item) => item.id === active);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length;
    const id = items[next].id;
    setActive(id);
    document.getElementById(base + '-tab-' + id)?.focus();
  }

  return <div className="ui-tabs">
    <div className="ui-tab-list" role="tablist" aria-label={label} onKeyDown={handleKeyDown}>
      {items.map((item) => <button key={item.id} id={base + '-tab-' + item.id} type="button" role="tab" aria-selected={active === item.id} aria-controls={base + '-panel-' + item.id} tabIndex={active === item.id ? 0 : -1} className="ui-tab" onClick={() => setActive(item.id)}>{item.label}</button>)}
    </div>
    {items.map((item) => <div key={item.id} id={base + '-panel-' + item.id} role="tabpanel" aria-labelledby={base + '-tab-' + item.id} className="ui-tab-panel" hidden={active !== item.id}>{item.content}</div>)}
  </div>;
}
