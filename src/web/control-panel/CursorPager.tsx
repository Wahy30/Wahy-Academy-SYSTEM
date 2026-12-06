import { DisabledReason, reasonAttrs } from '../disabled-reason';
export type CursorPagerProps={count:number;next:string|null;onBack:()=>void;onNext:(cursor:string)=>void};
type Presentation={className:string;previousClassName?:string;nextClassName?:string;reasonPrefix:string;combinedReason?:boolean};
/** Cursor history is domain-owned. Never infer totals or offsets from opaque server cursors. */
export function CursorPager({count,next,onBack,onNext,className,previousClassName,nextClassName,reasonPrefix,combinedReason=false}:CursorPagerProps & Presentation){
  const canPrev=count>0,canNext=!!next,previousReason=canPrev?null:'دي أول صفحة.',nextReason=canNext?null:'مفيش صفحة تالية.';
  const combined=!canPrev&&!canNext?'مفيش صفحات تانية.':previousReason??nextReason;
  const previousId=combinedReason?reasonPrefix+'-reason':reasonPrefix+'-prev-reason',nextId=combinedReason?previousId:reasonPrefix+'-next-reason';
  return <div className={className}><button type="button" className={previousClassName} disabled={!canPrev} {...reasonAttrs(combinedReason?combined:previousReason,previousId)} onClick={()=>{if(canPrev)onBack();}}>السابقة</button><span>صفحة {(count+1).toLocaleString('ar-EG-u-nu-latn')}</span><button type="button" className={nextClassName} disabled={!canNext} {...reasonAttrs(combinedReason?combined:nextReason,nextId)} onClick={()=>{if(next)onNext(next);}}>التالية</button>{combinedReason?(combined&&<DisabledReason id={previousId}>{combined}</DisabledReason>):<>{previousReason&&<DisabledReason id={previousId}>{previousReason}</DisabledReason>}{nextReason&&<DisabledReason id={nextId}>{nextReason}</DisabledReason>}</>}</div>;
}
/** Compatibility presentation for existing financial cursor lists; no finance logic. */
export function BillingCursorPager(props:CursorPagerProps){return <CursorPager {...props} className="billing-pager" previousClassName="billing-secondary" nextClassName="billing-secondary" reasonPrefix="pager" combinedReason/>;}
