/** A single browser URL owner; releasing twice is harmless. */
export function objectUrlLease(blob:Blob){const url=URL.createObjectURL(blob);let live=true;return {url,release:()=>{if(live){live=false;URL.revokeObjectURL(url);}}};}
/** Browser-only delivery of an already authorized file. No fetching or permission decisions. */
export function downloadBlob(blob:Blob,name:string,{revokeDelay=0,noopener=true}:{revokeDelay?:number;noopener?:boolean}={}):void{
  const lease=objectUrlLease(blob),a=document.createElement('a');
  try{a.href=lease.url;a.download=name;if(noopener)a.rel='noopener';document.body.appendChild(a);a.click();}
  finally{a.remove();setTimeout(lease.release,revokeDelay);}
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
