import { lazy, Suspense } from 'react';
const Wizard=lazy(()=>import('./MappingEditor'));
export function Imports({userId}:{userId:string}) {
  return <section><h2>استيراد البيانات</h2><Suspense fallback={<p>جاري التحميل…</p>}><Wizard userId={userId} key={userId}/></Suspense></section>;
}
