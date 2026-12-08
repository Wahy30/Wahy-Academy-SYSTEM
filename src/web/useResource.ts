import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText, HttpError, readErrorText, RequestError } from './api';
import type { ApiErrorCode } from '../contracts/api';
import type { ErrorDetails } from '../shared/error-text';
import { acquireRequest, dropFresh, readAny, readFresh, writeFresh } from './resource-cache';

/** كاش للقوايم الثابتة (لابلز وقوائم مرجعية) جوّ الجلسة: بتتغير نادرًا، وأي تغيير بيتمسح مع تغيير الجلسة أو reload(). */
export const LABELS_STALE_MS = 60_000;
/** قرار 5 ديسمبر (بند الأداء 1): زمن صلاحية واحد لقوايم الشاشات (SWR). شاشات الأخطاء/السياسات بتفضل على 0
 *  عشان نسخة مخزنة متغطّيش خطأ حقيقي زي 403 أو تعارض سياسة. */
export const LIST_STALE_MS = 30_000;
/** قرار 5 ديسمبر (الأب): الشاشات المالية (الفواتير، الأسر، الخزينة) بزمن صلاحية ثوانٍ مش دقايق — الفلوس بتتغيّر
 *  بسرعة، ونسخة مخزّنة قديمة على شاشة مالية أخطر من نداء زيادة. الإبطال الصريح بعد أي كتابة بيفضل الأساس. */
export const FINANCE_STALE_MS = 5_000;
/** فشل تحميل (قراءة) مش كتابة: `read` بيفرّق النص في `ErrorState`، و`network` جاي من نفس المكان اللي بيختار
 *  نص الانقطاع (`api.ts`)، مش استنتاج من الكود في الواجهة. */
export type Resource<T> = { status: 'idle' | 'loading' } | { status: 'ready'; data: T } | { status: 'error'; message: string; code: ApiErrorCode; read: true; network: boolean; /** تفاصيل السيرفر (رقم المستند المانع…) — بتوصل للكومبوننت بدل ما تتكتب في اللوج وتضيع. */ details?: ErrorDetails };
/** قرار م٤: صلاحية نسخة السجل ٥ دقايق. أقل من كده = رسم فوري من الكاش من غير شبكة؛ أكتر = رسم الكاش فورًا
 *  مع مؤشر تحديث وطلب في الخلفية؛ مفيش نسخة = skeleton. */
export const RECORD_STALE_MS = 5 * 60_000;
/** key must change when the request's identity or filters change. Data lives only in this mounted screen. */
export function useResource<T>(key: string | null, load: (signal: AbortSignal) => Promise<T>, staleMs = 0, swr = false): { resource: Resource<T>; reload: () => void; refreshing: boolean } {
  const [revision, setRevision] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [result, setResult] = useState<{ key: string; revision: number; resource: Resource<T> } | null>(null);
  const generation = useRef(0), controller = useRef<AbortController | null>(null), loader = useRef(load), keyRef = useRef<string | null>(key);
  loader.current = load; keyRef.current = key;
  const reload = useCallback(() => { if (keyRef.current !== null) dropFresh(keyRef.current); generation.current++; controller.current?.abort(); setRevision(v => v + 1); }, []);
  useEffect(() => {
    if (key === null) { setResult(null); return; }
    const seq = ++generation.current, abort = new AbortController(); controller.current = abort;
    const fresh = readFresh<T>(key, staleMs);
    // م٤ (swr): نسخة منتهية موجودة؟ بنرسمها فورًا ونعلّم إن فيه تحديث شغّال، بدل skeleton.
    const stale = !fresh && swr ? readAny<T>(key) : undefined;
    // أداء (قرار 5 ديسمبر، بعد قياس QA): طالما النسخة المخزنة لسه في زمن صلاحيتها، مفيش طلب تاني خالص.
    // SWR اللي كان قبل كده كان بيعرض المخزن **ويعيد الطلب** في الخلفية، فالتنقّل billing ← families ← billing
    // كان بيعمل نداءين للقائمة في نفس الثانية. دلوقتي: طازة = عرض من الكاش من غير شبكة؛ منتهية = طلب جديد.
    setResult({ key, revision, resource: fresh || stale ? { status: 'ready', data: (fresh ?? stale)!.data } : { status: 'loading' } });
    setRefreshing(!!stale);
    if (fresh) return;
    let request: { promise: Promise<T>; release: () => void } | null = null;
    void (async () => {
      try {
        // الطلب بيتشارك مع أي تركيب تاني لنفس المفتاح والنطاق: أول تحميل بارد = نداء واحد مش 3.
        // آخر شاشة بتخرج هي اللي بتلغي الطلب، فالحراسة (إلغاء القراءة عند الخروج/سحب الصلاحية) زي ما هي.
        request = acquireRequest(key, s => loader.current(s));
        const data = await request.promise;
        if (seq === generation.current) { writeFresh(key, staleMs, data); setResult({ key, revision, resource: { status: 'ready', data } }); setRefreshing(false); }
      } catch (e) {
        // فشل إعادة التحقق ومعروض نسخة مخزنة: بنسيب البيانات القديمة بدل ما نقلب الشاشة لخطأ.
        if (seq === generation.current && !fresh && !stale) setResult({ key, revision, resource: { status: 'error', message: readErrorText(e), code: e instanceof HttpError ? e.code : 'internal', read: true, network: e instanceof RequestError, details: e instanceof HttpError ? e.details : undefined } });
      }
    })();
    return () => { generation.current++; abort.abort(); if (controller.current === abort) controller.current = null; request?.release(); };
  }, [key, revision]);
  return { resource: key === null ? { status: 'idle' } : result?.key === key && result.revision === revision ? result.resource : { status: 'loading' }, reload, refreshing: refreshing && result?.key === key };
}
