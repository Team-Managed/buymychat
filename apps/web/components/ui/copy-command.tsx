'use client';
import { useRef, useState } from 'react';

export function CopyCommand({ command }: { command: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'select'>('idle');
  const commandRef = useRef<HTMLElement>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setStatus('copied');
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      if (commandRef.current && selection) {
        range.selectNodeContents(commandRef.current);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      setStatus('select');
    }
    window.setTimeout(() => setStatus('idle'), 1800);
  }

  return <div className="ui-command"><code ref={commandRef}>{command}</code><button type="button" className="ui-button ui-button--quiet ui-button--sm" onClick={copy}>{status === 'copied' ? 'Copied' : status === 'select' ? 'Selected' : 'Copy'}</button><span className="sr-only" aria-live="polite">{status === 'copied' ? 'Command copied' : status === 'select' ? 'Command selected. Press Control C to copy.' : ''}</span></div>;
}
