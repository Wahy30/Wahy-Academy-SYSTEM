// زرار المساعد العائم: شات بيقرا من بيانات السيستم بأدوات قراءة بصلاحية المستخدم. الرد بيتكتب في الخلفية (مفيش اتصال بالموديل جوه الطلب).
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, errorText } from '../../../web/api';
import './assistantChat.css';

interface Msg { id: string; question: string; answer: string | null; status: 'pending' | 'ready' | 'failed'; created_at: string }
const ERR: Record<string, string> = { assistant_disabled: 'المساعد مقفول. المالك أو الإدارة يفعّلوه من الإعدادات.', assistant_daily_limit: 'الحد اليومي للمساعد خلص. يرجع بكرة.', assistant_busy: 'استنى الرد اللي قبله يخلص.' };
const errText = (e: unknown) => errorText(e);

export function AssistantChat({ page }: { page: string }) {
  const [open, setOpen] = useState(false), [items, setItems] = useState<Msg[]>([]), [text, setText] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null), polls = useRef(0);
  const load = async () => { try { const r = await api<{ items: Msg[] }>('GET', '/assistant/chat'); setItems(r.items ?? []); } catch (e) { setError(errText(e)); } };
  useEffect(() => { if (open) { setError(null); void load(); } }, [open]);
  const pending = items.some(m => m.status === 'pending');
  useEffect(() => {
    if (!open || !pending) { polls.current = 0; return; }
    if (polls.current > 60) return;
    const t = setTimeout(() => { polls.current++; void load(); }, 3000);
    return () => clearTimeout(t);
  }, [open, pending, items]);
  useEffect(() => { list.current?.scrollTo?.({ top: list.current.scrollHeight }); }, [items, open]);
  async function send(e: FormEvent) {
    e.preventDefault(); const q = text.trim(); if (!q || busy) return;
    setBusy(true); setError(null);
    try { await api('POST', '/assistant/chat', { question: q, page }, undefined, ERR); setText(''); await load(); } catch (err) { setError(errText(err)); } finally { setBusy(false); }
  }
  async function clear() {
    if (!window.confirm('مسح المحادثة مع المساعد؟')) return;
    try { await api('POST', '/assistant/chat/clear', {}); setItems([]); } catch (err) { setError(errText(err)); }
  }
  return <div className="assistant-chat" dir="rtl">
    {open && <section className="assistant-panel" role="dialog" aria-label="مساعد وحي">
      <header><strong>مساعد وحي</strong><span className="hint">بيقرا من بيانات السيستم حسب صلاحيتك، ومبيغيّرش حاجة.</span>
        <div><button type="button" className="link" onClick={() => void clear()}>مسح</button><button type="button" className="link" aria-label="قفل" onClick={() => setOpen(false)}>✕</button></div></header>
      <div className="assistant-list" ref={list}>
        {items.length === 0 && <p className="hint">اسألني مثلًا: «أخبار أسرة أحمد إيه؟»، «كام تجربة الأسبوع ده؟»، «الإيراد آخر ٣٠ يوم؟»، «مهامي إيه؟»، أو إزاي أعمل حاجة في السيستم.</p>}
        {items.map(m => <div key={m.id}><p className="assistant-q"><bdi dir="auto">{m.question}</bdi></p>
          <p className="assistant-a">{m.status === 'pending' ? 'بيكتب…' : m.status === 'failed' ? 'معرفتش أرد دلوقتي. جرّب تاني بعد شوية.' : <bdi dir="auto">{m.answer}</bdi>}</p></div>)}
      </div>
      {error && <p role="alert" className="assistant-error">{error}</p>}
      <form onSubmit={send}><textarea rows={2} maxLength={1000} value={text} placeholder="اكتب سؤالك…" disabled={busy} onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
        <button type="submit" disabled={busy || !text.trim()}>إرسال</button></form>
    </section>}
    <button type="button" className="assistant-fab" aria-label="مساعد وحي" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? '✕' : '✦'}</button>
  </div>;
}
