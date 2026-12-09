// شريط التحكم — الـcontext والهوك في الطبقة الأولى (٩ ديسمبر ٢٠٢٦).
// السبب: `useToolbar` كان بيستورد من `web/shell/ControlPanel`، فأي شاشة موديول بتعلن شريطها كانت بتعمل
// استيراد مقلوب (domain→web:app) — وده اللي بوابة الطبقات بتقفل عليه. الهوك نفسه مفيهوش كود تطبيق:
// context + effect + قيمة منطقية، فمكانه الطبيعي هنا، والـ`PanelHost` (اللي بيعرف الصفحات والصلاحيات)
// بيفضل في الشِل وبيستورد الـcontext من هنا.
import { createContext, useContext, useEffect, useRef } from 'react';
import type { PanelConfig, FormEditStatus } from '../control-panel/types';

export type PanelStore = {
  set: (cfg: PanelConfig | null) => void;
  /** Separate ownership: an editor must not replace the parent view's toolbar. */
  registerFormStatus?: (status: FormEditStatus) => () => void;
};
export const PanelCtx = createContext<PanelStore | null>(null);

/** الصفحة بتعلن شريط التحكم بتاعها من غير ما ترسمه. المفتاح بيوصف الحالة اللي الشريط بيعرضها. */
export function useToolbar(cfg: PanelConfig, key: string) {
  const store = useContext(PanelCtx);
  const ref = useRef(cfg);
  ref.current = cfg;
  useEffect(() => { store?.set(ref.current); return () => store?.set(null); }, [store, key]);
  return store !== null;
}

/** Registers only an opted-in full-page editor; the latest callback is read at invocation. */
export function useFormStatus(status: FormEditStatus | null): boolean {
  const store = useContext(PanelCtx);
  const latest = useRef(status);
  latest.current = status;
  const key = status ? JSON.stringify([status.formId, status.mode, status.isNew, status.busy]) : '';
  useEffect(() => {
    if (!key || !latest.current || !store?.registerFormStatus) return;
    const current = latest.current;
    return store.registerFormStatus({ ...current, onDiscard: () => latest.current?.onDiscard() });
  }, [store, key]);
  return !!status && !!store?.registerFormStatus;
}
