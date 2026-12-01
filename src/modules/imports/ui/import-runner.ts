import { KINDS, LIMITS, type ImportKind } from './mapping-model';
import { ImportError, rowKey, scanReport, validImportId, type ImportClient, type Report, type Rejection, type Detail, type StageAck } from './import-client';
import type { Preview, PreviewRow } from './normalize';
export type ConfirmedPreview={revision:number;preview:Preview;allowRejected:boolean};
export function confirmPreview(preview:Preview|null,revision:number,confirmedRevision:number,allowRejected:boolean,confirmed:boolean):ConfirmedPreview {
  if(!confirmed||!preview||revision!==confirmedRevision||preview.issues.length||!preview.rows.length||(!allowRejected&&preview.rows.some(r=>r.issues.length)))throw new Error('not_confirmed');
  return {revision,preview,allowRejected};
}
export class RunGate {
  private running=false;
  async run<T>(fn:()=>Promise<T>):Promise<T>{if(this.running)throw new Error('already_running');this.running=true;try{return await fn();}finally{this.running=false;}}
}
export function wait(ms:number,signal:AbortSignal):Promise<void>{
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(new Error('cancelled'));return;}
    const cancel=()=>{clearTimeout(timer);signal.removeEventListener('abort',cancel);reject(new Error('cancelled'));};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve();},ms);
    signal.addEventListener('abort',cancel,{once:true});
  });
}
const abort=(signal:AbortSignal)=>{if(signal.aborted)throw new Error('cancelled');};
export type RunnerOptions={signal:AbortSignal;client:ImportClient;confirmed:ConfirmedPreview;sessionId?:string;onSession:(id:string)=>void;onReport:(report:Report)=>void;pause?:(ms:number,signal:AbortSignal)=>Promise<void>};
// unconfirmed, owner to confirm: one write at a time, 20 pending maximum, 30–60s polling/backpressure.
export async function runImport(o:RunnerOptions):Promise<Report>{
  const {signal,client,confirmed}=o, rows=confirmed.preview.rows, sleep=o.pause??wait;
  abort(signal);
  if(confirmed.preview.issues.length||!rows.length||(!confirmed.allowRejected&&rows.some(r=>r.issues.length)))throw new Error('not_confirmed');
  const declared=Object.fromEntries(KINDS.map(k=>[k,rows.filter(r=>r.kind===k).length])) as Record<ImportKind,number>;
  const expected=new Set(rows.map(r=>rowKey(r.kind,r.row_number)));
  if(expected.size!==rows.length||rows.length>LIMITS.rows)throw new Error('seal_mismatch');
  let id=o.sessionId;
  if(!id){const created=await client.create(declared);if(!validImportId(created.id)||created.status!=='open')throw new Error('uncertain_write');id=created.id;o.onSession(id);}
  const session=id;
  let state=await scanReport(client,session,signal), pending=state.report.pending, delay:number=LIMITS.pollMs;
  const stagedIds=new Map<string,string>();
  const publish=()=>{abort(signal);o.onReport(state.report);};
  const verifySubset=()=>{if([...state.rows.keys()].some(k=>!expected.has(k)))throw new Error('seal_mismatch');};
  const refresh=async()=>{abort(signal);state=await scanReport(client,session,signal);pending=state.report.pending;verifySubset();publish();};
  // A normal poll reads the first page only; every additional report page repeats aggregate SQL on D1.
  const summary=async()=>{abort(signal);const report=await client.report(session);for(const r of report.rows)state.rows.set(rowKey(r.kind,r.row_number),r);state.report=report;pending=report.pending;verifySubset();publish();};
  const poll=async()=>{await sleep(delay,signal);delay=Math.min(delay*2,LIMITS.maxPollMs);await summary();};
  verifySubset();publish();
  const references=(r:PreviewRow):[ImportKind,string][]=>r.kind==='children'?[['families','family_row_number']]:r.kind==='subscriptions'?[['children','child_row_number'],['teachers','teacher_row_number']]:[];
  function dependency(r:PreviewRow):'ready'|'pending'|'failed' {
    const refs=references(r);
    let result:'ready'|'pending'|'failed'='ready';
    for(const [kind,field] of refs){const n=r.cells[field!];if(n===undefined)continue;const dep=state.rows.get(rowKey(kind as ImportKind,n as number));if(!dep||dep.status==='failed'||dep.status==='erased')return 'failed';if(dep.status==='pending')result='pending';}
    return result;
  }
  async function refreshDependencies(r:PreviewRow){
    for(const [kind,field] of references(r)){
      const number=r.cells[field];if(number===undefined)continue;const key=rowKey(kind,number as number),dep=state.rows.get(key);if(dep?.status!=='pending')continue;
      const id=stagedIds.get(key);if(!id){await refresh();return;} // unknown ACK / same-tab recovery: no row ID in report.
      abort(signal);const outcome=await client.rowStatus(kind,id);if(outcome.row_number!==number)throw new Error('report_invalid');
      state.rows.set(key,{kind,row_number:outcome.row_number,status:outcome.status,reason_key:outcome.reason_key,origin:'server'});
    }
  }
  async function reconcileWrite(r:PreviewRow,action:()=>Promise<unknown>,rejection?:Rejection):Promise<void>{
    abort(signal);const key=rowKey(r.kind,r.row_number);
    try{const result=await action();abort(signal);if(!rejection){const ack=result as StageAck;if(!validImportId(ack?.id)||ack.status!=='pending')throw new Error('uncertain_write');stagedIds.set(key,ack.id);pending++;}state.rows.set(key,{kind:r.kind,row_number:r.row_number,status:rejection?'failed':'pending',reason_key:rejection??null,origin:rejection?'client':'server'});return;}
    catch(e){
      abort(signal);
      if(e instanceof ImportError&&[401,403,404,429].includes(e.status))throw e;
      await refresh();if(state.rows.has(key))return;
      if(!rejection&&e instanceof ImportError&&[400,409,422].includes(e.status)){
        // 409 is ambiguous until a durable lookup. Never record a rejection for a staged row.
        await reconcileWrite(r,()=>client.reject(session,r.kind,r.row_number,'server_rejected'),'server_rejected');return;
      }
      throw new Error('uncertain_write');
    }
  }
  if(state.report.status==='open'){
    for(const kind of KINDS){
      for(const r of rows.filter(x=>x.kind===kind)){
        abort(signal);const key=rowKey(kind,r.row_number);if(state.rows.has(key))continue;
        while(pending>=LIMITS.pending)await poll();
        let reason:Rejection|undefined;
        if(r.issues.length)reason=r.issues.some(i=>i.code==='dependency_failed')?'dependency_failed':'client_invalid';
        else {await refreshDependencies(r);while(dependency(r)==='pending'){await poll();await refreshDependencies(r);}if(dependency(r)==='failed')reason='dependency_failed';}
        if(reason)await reconcileWrite(r,()=>client.reject(session,kind,r.row_number,reason!),reason);
        else await reconcileWrite(r,()=>client.stage(session,kind,{row_number:r.row_number,cells:r.cells}));
      }
      if(declared[kind])await summary();
    }
    await refresh();
    if(KINDS.some(k=>state.report.by_kind[k].total!==declared[k])||state.rows.size!==expected.size||[...expected].some(k=>!state.rows.has(k)))throw new Error('seal_mismatch');
    try{await client.seal(session,declared);}catch(e){await refresh();if(state.report.status==='open')throw e;}
    await summary();
  }
  if(state.report.status==='open')throw new Error('seal_mismatch');
  if(KINDS.some(k=>state.report.by_kind[k].total!==declared[k])||state.rows.size!==expected.size)throw new Error('seal_mismatch');
  const completed=()=>state.report.status==='completed';
  while(!completed()){
    abort(signal);
    if(state.report.pending>0){await poll();continue;}
    try{await client.complete(session);}catch(e){if(!(e instanceof ImportError&&e.status===409)){await refresh();if(!completed())throw e;}}
    await summary();if(!completed())await poll();
  }
  return state.report;
}
