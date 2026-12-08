import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
/** One measured scroll owner. Presentation wrappers inside it must not own another scrollport. */
export function TableScroll({label,className,children,view,alwaysFocusable=false}:{label:string;className:string;children:ReactNode;view?:'list';alwaysFocusable?:boolean}){
  const box=useRef<HTMLDivElement>(null),[overflow,setOverflow]=useState(false);
  useLayoutEffect(()=>{const el=box.current;if(!el)return;// التعليمة بتظهر بس لما الحاوي فعلاً قابل للسكرول: تعليمة «اسحب» على حاوي مالوش سكرول بتوعد بحاجة مش موجودة (عيب مقيس 8 ديسمبر 2026 على #/users عند ١٠٢٤).
    const measure=()=>{const ox=getComputedStyle(el).overflowX;setOverflow(el.scrollWidth-el.clientWidth>1&&ox!=='visible'&&ox!=='clip');};measure();const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);observer?.observe(el);el.querySelectorAll('table').forEach(t=>observer?.observe(t));window.addEventListener('resize',measure);return()=>{observer?.disconnect();window.removeEventListener('resize',measure);};},[children]);
  const focusable=alwaysFocusable||overflow;
  return <>{overflow&&<p className="lv-scroll-hint">اسحب الجدول أفقيًا لعرض باقي الأعمدة.</p>}<div className={className} data-view={view} ref={box} role={focusable?'region':undefined} aria-label={focusable?label:undefined} tabIndex={focusable?0:undefined}>{children}</div></>;
}
