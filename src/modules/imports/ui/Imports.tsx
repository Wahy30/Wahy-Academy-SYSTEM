import { lazy, Suspense } from 'react';
import { LoadingState, PageHeader } from '../../../web/ui/components';
const Wizard=lazy(()=>import('./MappingEditor'));
export function Imports({userId}:{userId:string}) {
  return <section><PageHeader/><Suspense fallback={<LoadingState/>}><Wizard userId={userId} key={userId}/></Suspense></section>;
}
