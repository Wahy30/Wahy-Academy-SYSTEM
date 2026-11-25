import { LIMITS, checkWorkbook, type Sheet } from './mapping-model';
export function checkFile(file: File) {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('file_format');
  if (!file.size || file.size > LIMITS.bytes) throw new Error('file_size');
}
export type ParseReply = {ok:true;sheets:Sheet[]} | {ok:false;code:string};
export function readWorkbook(file:File,signal:AbortSignal,makeWorker=()=>new Worker(new URL('./excel.worker.ts',import.meta.url),{type:'module'}),timeout:number=LIMITS.timeoutMs):Promise<Sheet[]> {
  checkFile(file);
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(new Error('cancelled'));return;}
    const worker=makeWorker(); let settled=false;
    const finish=(error?:string,sheets?:Sheet[])=>{if(settled)return;settled=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);worker.terminate(); if(error)reject(new Error(error));else resolve(sheets!);};
    const cancel=()=>finish('cancelled'),timer=setTimeout(()=>finish('parse_timeout'),timeout);
    signal.addEventListener('abort',cancel,{once:true});
    worker.onmessage=(e:MessageEvent<ParseReply>)=>{if(settled)return;try{if(e.data.ok)finish(undefined,checkWorkbook(e.data.sheets));else finish(['file_format','workbook_limit'].includes(e.data.code)?e.data.code:'parse_failed');}catch{finish('workbook_limit');}};
    worker.onerror=()=>finish('parse_failed');
    try{worker.postMessage(file);}catch{finish('parse_failed');}
  });
}
