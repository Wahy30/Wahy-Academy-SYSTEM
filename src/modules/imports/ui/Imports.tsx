import { lazy, Suspense } from 'react';
import { LoadingState } from '../../../web/components';
const Wizard=lazy(()=>import('./MappingEditor'));
export function Imports({userId}:{userId:string}) {
  return <section><h2>استيراد البيانات</h2><Suspense fallback={<LoadingState/>}><Wizard userId={userId} key={userId}/></Suspense></section>;
}
