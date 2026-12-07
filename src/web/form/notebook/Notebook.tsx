import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import './notebook.css';

/** `count` shows a small pill after the label (Odoo-style record counts). It lives in a data attribute, so the tab's
 *  text stays the label alone; a string label also gets a "label (count)" title. */
export type NotebookTab<K extends string> = { key: K; label: ReactNode; content: ReactNode; disabled?: boolean; count?: number };
export type NotebookProps<K extends string> = { tabs: readonly NotebookTab<K>[]; activeKey: K | null; onChange: (key: K) => void; label: string };

/** Controlled content tabs; pass only permitted tabs. Inactive panel content is not mounted. */
export function Notebook<K extends string>({ tabs, activeKey, onChange, label }: NotebookProps<K>) {
  const id = useId(), [focusKey, setFocusKey] = useState<K | null>(null);
  const enabled = tabs.filter(tab => !tab.disabled), selected = enabled.find(tab => tab.key === activeKey);
  const focused = enabled.find(tab => tab.key === focusKey), tabStop = focused ?? selected ?? enabled[0];
  // Removing or disabling a focused tab need not dispatch blur in every browser.
  const focusIsValid = focused !== undefined;
  useEffect(() => { if (focusKey !== null && !focusIsValid) setFocusKey(null); }, [focusKey, focusIsValid]);
  // Stable, unambiguous IDs even if a key contains whitespace or an unpaired surrogate.
  const keyId = (key: K) => Array.from(key, ch => ch.codePointAt(0)!.toString(16)).join('-');
  const tabId = (key: K) => id + '-tab-' + keyId(key), panelId = (key: K) => id + '-panel-' + keyId(key);
  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, key: K) {
    const index = enabled.findIndex(tab => tab.key === key);
    if (index < 0) return;
    const direction = event.currentTarget.ownerDocument.defaultView?.getComputedStyle(event.currentTarget).direction || event.currentTarget.closest('[dir]')?.getAttribute('dir') || 'ltr';
    let next: number;
    switch (event.key) {
      case 'Home': next = 0; break;
      case 'End': next = enabled.length - 1; break;
      case 'ArrowRight': next = index + (direction === 'rtl' ? -1 : 1); break;
      case 'ArrowLeft': next = index + (direction === 'rtl' ? 1 : -1); break;
      default: return;
    }
    event.preventDefault();
    const target = enabled[(next + enabled.length) % enabled.length];
    if (target) event.currentTarget.ownerDocument.getElementById(tabId(target.key))?.focus();
  }
  if (!tabs.length) return null;
  return <div className="wahy-notebook">
    <div className="wahy-notebook-tabs" role="tablist" aria-label={label} onBlur={event => { if (!event.relatedTarget || !event.currentTarget.contains(event.relatedTarget)) setFocusKey(null); }}>
      {tabs.map(tab => <button key={tab.key} id={tabId(tab.key)} type="button" role="tab" className="wahy-notebook-tab" aria-controls={panelId(tab.key)} aria-selected={selected?.key === tab.key} tabIndex={tabStop?.key === tab.key ? 0 : -1} disabled={tab.disabled} data-count={typeof tab.count === 'number' ? tab.count : undefined} title={typeof tab.count === 'number' && typeof tab.label === 'string' ? tab.label + ' (' + tab.count + ')' : undefined} onFocus={() => setFocusKey(tab.key)} onKeyDown={event => moveFocus(event, tab.key)} onClick={() => { if (!tab.disabled && tab.key !== activeKey) onChange(tab.key); }}>{tab.label}</button>)}
    </div>
    {tabs.map(tab => <div key={tab.key} id={panelId(tab.key)} role="tabpanel" aria-labelledby={tabId(tab.key)} hidden={selected?.key !== tab.key} tabIndex={selected?.key === tab.key ? 0 : undefined} className="wahy-notebook-panel">{selected?.key === tab.key ? tab.content : null}</div>)}
  </div>;
}
