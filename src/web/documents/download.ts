/** Browser-only delivery of an already authorized file. No fetching or permission decisions. */
export function downloadBlob(blob:Blob,name:string,{revokeDelay=0,noopener=true}:{revokeDelay?:number;noopener?:boolean}={}):void{
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  try{a.href=url;a.download=name;if(noopener)a.rel='noopener';document.body.appendChild(a);a.click();}
  finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),revokeDelay);}
}
export async function shareOrDownload(blob: Blob, name: string, mime = 'image/png'): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], name, { type: mime });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file] }); return 'shared'; }
    catch (e) { if ((e as DOMException)?.name === 'AbortError') return 'cancelled'; }
  }
  downloadBlob(blob,name,{revokeDelay:1000,noopener:false});
  return 'downloaded';
}
