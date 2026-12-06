'use client';
import { useRef, useState } from 'react';
import { tokens } from '@/lib/highlight';

export function CopyCommand({ command, highlight = false }: { command: string; highlight?: boolean }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'select'>('idle');
  const commandRef = useRef<HTMLElement>(null);

  async function copy() {
    try {
      // Shown split over lines, copied as one, so it pastes in any shell (Windows has no \ line continuation).
      await navigator.clipboard.writeText(command.replace(/ *\\\n\s*/g, ' '));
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

  return <div className="ui-command"><code ref={commandRef}>{highlight ? tokens(command).map((part, index) => (part.kind ? <span key={index} className={`tok-${part.kind}`}>{part.text}</span> : part.text)) : command}</code><button type="button" className="ui-button ui-button--quiet ui-button--sm" onClick={copy}>{status === 'copied' ? 'Copied' : status === 'select' ? 'Selected' : 'Copy'}</button><span className="sr-only" aria-live="polite">{status === 'copied' ? 'Command copied' : status === 'select' ? 'Command selected. Press Control C to copy.' : ''}</span></div>;
}
