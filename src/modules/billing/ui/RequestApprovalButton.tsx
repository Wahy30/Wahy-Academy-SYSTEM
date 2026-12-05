import { useState } from 'react';
import { errorText, type Me } from '../../../web/api';
import { requestApproval, type RequestableOperation } from './approvals-client';

/** زر «طلب الاعتماد» (قرار 6 ديسمبر): بعد الطلب المسودة بتتقفل، وأي تعديل بعده = مسودة جديدة وطلب جديد. */
export function RequestApprovalButton({ me, type, id, onDone }: { me: Me; type: RequestableOperation; id: string; onDone?: () => void }) {
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle'), [error, setError] = useState('');
  async function send() {
    if (state !== 'idle') return;
    setState('busy'); setError('');
    try { await requestApproval(me, type, id, new AbortController().signal); setState('sent'); onDone?.(); }
    catch (e) { setState('idle'); setError(errorText(e)); }
  }
  return <span className="request-approval">
    <button type="button" className="billing-secondary" disabled={state !== 'idle'} onClick={() => void send()}>{state === 'sent' ? 'اتبعت للاعتماد (المسودة مقفولة)' : 'طلب الاعتماد'}</button>
    {error && <span role="alert" className="hint">{error}</span>}
  </span>;
}
