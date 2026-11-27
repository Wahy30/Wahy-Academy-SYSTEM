import { useEffect,useRef } from 'react';
/** Focus a mounted stage heading only when its stage changes; never on ordinary field edits. */
export function useFinanceHeadingFocus(stage:string,focusOnMount=false){
  const heading=useRef<HTMLHeadingElement>(null),previous=useRef<string|null>(focusOnMount?null:stage);
  useEffect(()=>{if(previous.current===stage)return;previous.current=stage;heading.current?.focus();},[stage]);
  return heading;
}
