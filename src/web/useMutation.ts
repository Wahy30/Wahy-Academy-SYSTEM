import { registeredText, type ErrorDetails, type UiErrorCode } from '../shared/error-text';
import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText, HttpError } from './api';
import type { ApiErrorCode } from '../contracts/api';

// نص واحد للحالة الواحدة: الحالة بتيجي من السجل، مفيش جملة خطأ مكتوبة في الكود (قرار المالك ٨ ديسمبر).
export const UNCERTAIN_WRITE = registeredText('result_uncertain')!;
export type MutationResult<T> = { status: 'success'; data: T } | { status: 'error'; code: ApiErrorCode; message: string; reason?: string } | { status: 'uncertain'; message: string } | { status: 'busy' | 'stale' };
/** One write at a time; an uncertain write requires explicit review before another submission. */
export function useMutation() {
  const [pending, setPending] = useState(false), [message, setMessage] = useState<string | null>(null), [code, setCode] = useState<UiErrorCode | null>(null), [uncertain, setUncertain] = useState(false), [details, setDetails] = useState<ErrorDetails | null>(null);
  const lock = useRef(false), blocked = useRef(false), mounted = useRef(false), epoch = useRef(0), controller = useRef<AbortController | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; epoch.current++; controller.current?.abort(); lock.current = false; blocked.current = false; };
  }, []);
  const run = useCallback(async <T,>(operation: (signal: AbortSignal) => Promise<T>): Promise<MutationResult<T>> => {
    if (!mounted.current) return { status: 'stale' };
    if (lock.current) return { status: 'busy' };
    if (blocked.current) return { status: 'uncertain', message: UNCERTAIN_WRITE };
    const seq = ++epoch.current, abort = new AbortController(); controller.current = abort; lock.current = true;
    setPending(true); setMessage(null); setCode(null); setDetails(null);
    try {
      const data = await operation(abort.signal);
      return seq === epoch.current ? { status: 'success', data } : { status: 'stale' };
    } catch (e) {
      if (seq !== epoch.current) return { status: 'stale' };
      if (e instanceof HttpError && e.status >= 400 && e.status < 500) {
        const text = errorText(e); setMessage(text); setCode(e.code); setDetails(e.details ?? null); return { status: 'error', code: e.code, message: text, reason: e.reason };
      }
      blocked.current = true; setUncertain(true); setMessage(UNCERTAIN_WRITE); setCode('result_uncertain');
      return { status: 'uncertain', message: UNCERTAIN_WRITE };
    } finally {
      if (seq === epoch.current) { lock.current = false; controller.current = null; setPending(false); }
    }
  }, []);
  const resetAfterReview = useCallback(() => {
    if (lock.current || !mounted.current) return;
    blocked.current = false; setUncertain(false); setMessage(null); setCode(null); setDetails(null);
  }, []);
  return { run, pending, message, code, details, uncertain, resetAfterReview };
}
