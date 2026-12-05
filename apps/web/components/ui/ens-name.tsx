'use client';
import { useState } from 'react';

export function EnsName({ name, href }: { name: string; href?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(name);
    } catch {
      const input = document.createElement('textarea');
      input.value = name;
      input.setAttribute('readonly', '');
      input.style.position = 'fixed';
      input.style.opacity = '0';
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      input.remove();
    }

    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  return (
    <span className="ui-ens-name">
      {href ? <a href={href}>{name}</a> : <span>{name}</span>}
      <button
        type="button"
        className="ui-copy-icon"
        onClick={copy}
        aria-label={copied ? 'ENS name copied' : 'Copy ' + name}
      >
        {copied ? '✓' : '⧉'}
      </button>
    </span>
  );
}
