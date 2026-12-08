import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/cairo/400.css';
import '@fontsource/cairo/500.css';
import '@fontsource/cairo/600.css';
import '@fontsource/cairo/700.css';
import '@fontsource/cairo/800.css';
import { App } from './App';
import { Portal, Unsubscribe } from './PublicPages';
import { bootWatchdog, chunkError, handleChunkFailure, sessionEnv } from './boot-recovery';
import './tokens.css';
import './styles.css';

// باندل جديد = شنكات قديمة بتتشال، فأي تاب مفتوح على نسخة قديمة بيقع في dynamic import.
// كل السلوك ده في `boot-recovery.ts` (مصدر واحد): هنا بنوصّل المستمعين بس، و`App.tsx` بينادي نفس الدالة
// من مسار الرندر، وحارس الإقلاع بيتأكد إن الصفحة مش سايبة المستخدم على شاشة فاضية.
const env = sessionEnv();
const onFailure = () => { handleChunkFailure(env); };
window.addEventListener('unhandledrejection', e => { const m = String((e.reason && e.reason.message) || e.reason || ''); if (chunkError(m)) onFailure(); });
window.addEventListener('error', e => { const m = String(e.message || ''); if (chunkError(m)) onFailure(); });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {window.location.pathname === '/unsubscribe' ? <Unsubscribe /> : window.location.pathname === '/portal' ? <Portal /> : <App />}
  </StrictMode>,
);
// الإقلاع الناجح بيمسح العدّاد (جوه الحارس)، والفاشل بيعمل محاولة تانية وبعدها بيقول للمستخدم.
// مؤشر الإقلاع جوّه #root، فعدّ الأبناء مش كفاية — لازم نتأكد إن React رسم حاجة غير المؤشر.
bootWatchdog({ ...env, rootEmpty: () => !document.querySelector('#root > :not(.boot-loader)') });
