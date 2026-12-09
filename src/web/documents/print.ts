import {useEffect,useRef,useState} from 'react';
import {objectUrlLease} from './download';
/** Owns preview URL, browser print events and disposal on unmount. Eligibility/rendering remain with the caller. */
export function useDocumentPrint(load:()=>Promise<Blob|null>,messages:{unavailable:string;failed:string|((error:unknown)=>string);blocked:string}){
  const [url,setUrl]=useState<string|null>(null),[printing,setPrinting]=useState(false),[note,setNote]=useState<string|null>(null);
  const mounted=useRef(false),busy=useRef(false),lease=useRef<ReturnType<typeof objectUrlLease>|null>(null);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;lease.current?.release();lease.current=null;};},[]);
  async function print(){if(busy.current||lease.current)return;busy.current=true;setPrinting(true);setNote(null);try{const blob=await load();if(!mounted.current)return;if(!blob){setNote(messages.unavailable);return;}lease.current=objectUrlLease(blob);setUrl(lease.current.url);}catch(e){if(mounted.current)setNote(typeof messages.failed==='function'?messages.failed(e):messages.failed);}finally{busy.current=false;if(mounted.current)setPrinting(false);}}
  useEffect(()=>{if(!url)return;const current=lease.current;const after=()=>{current?.release();if(lease.current===current){lease.current=null;if(mounted.current)setUrl(null);}};const timer=setTimeout(()=>{try{window.print();}catch{if(mounted.current)setNote(messages.blocked);after();}},80);window.addEventListener('afterprint',after);return()=>{clearTimeout(timer);window.removeEventListener('afterprint',after);current?.release();};},[url,messages.blocked]);
  return {url,printing,note,print};
}
