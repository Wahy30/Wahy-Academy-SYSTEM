// ٩ ديسمبر ٢٠٢٦ — قاعدة واحدة للقراءات الثانوية: **فشل القراءة ≠ «مفيش بيانات»**.
//
// العيب المتكرر: كل بلوك كان بيعمل `.catch(() => setX([]))` أو `setLocked(false)`، فالفشل كان بيظهر
// للموظف زي صفر أو قايمة فاضية أو «الشهر مفتوح». النتيجة إنه يبني قرار على معلومة غلط.
// الهوك بيرجّع `failed` صريحة عشان الشاشة تقول «مش قادرين نقرا» بدل ما تدّعي إن مفيش حاجة.
import { useEffect, useState } from 'react';

export type OptionalRead<T> = { data: T | null; failed: boolean };

/**
 * `key` = هوية القراءة (null معناها «مش محتاجين نقرا دلوقتي»).
 * `load` بتاخد AbortSignal وترمي لو فشلت — الهوك بيلتقط ويسجّل `failed`.
 */
export function useOptionalRead<T>(key: string | null, load: (signal: AbortSignal) => Promise<T>): OptionalRead<T> {
  const [state, setState] = useState<OptionalRead<T>>({ data: null, failed: false });
  useEffect(() => {
    setState({ data: null, failed: false });
    if (key === null) return;
    const controller = new AbortController();
    load(controller.signal)
      .then((data) => { if (!controller.signal.aborted) setState({ data, failed: false }); })
      .catch(() => { if (!controller.signal.aborted) setState({ data: null, failed: true }); });
    return () => controller.abort();
    // القراءة مربوطة بالـkey بس: تغييره هو اللي يعيد التحميل.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}
