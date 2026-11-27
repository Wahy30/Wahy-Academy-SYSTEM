// Local dry run only: no network, no stored report, no publication or payroll side effects.
import type { Env } from '../../worker/env';
import { fields,forbidden,invalid,type AcademicCtx } from './academic-report-policy';
import { ApiError } from '../../contracts/api';
import { readTeacherReport,compareTeacherReports } from './teacher-reports';
import { readCohortReport } from './cohort-reports';
export class FakeAcademicReportAdapter{
  private readonly receipts=new Set<string>();
  attempts=0;
  constructor(private readonly beforeRecheck:()=>Promise<void> = async()=>{},private failures=0){}
  async prepare(){await this.beforeRecheck();}
  accept(key:string):'accepted'|'retryable'{this.attempts++;if(this.receipts.has(key))return 'accepted';if(this.failures>0){this.failures--;return 'retryable';}this.receipts.add(key);return 'accepted';}
  get acceptedCount(){return this.receipts.size;}
}
async function fingerprint(value:string){const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');}
export async function simulateAcademicReport(env:Pick<Env,'APP_ENV'|'DB'>,ctx:AcademicCtx,input:unknown,adapter:FakeAcademicReportAdapter){
  if(env.APP_ENV!=='local'||env.DB!==ctx.db||!(adapter instanceof FakeAcademicReportAdapter))return forbidden();
  const v=fields(input,['kind','query']),kind=v.kind;
  const read=kind==='teacher'?readTeacherReport:kind==='compare'?compareTeacherReports:kind==='cohort'?readCohortReport:null;if(!read)return invalid('invalid academic report kind');
  const before=JSON.stringify(await read(ctx,v.query)),p=ctx.auth.principal;if(p.kind!=='user')return forbidden();
  const key=await fingerprint(JSON.stringify([p.userId,p.role,kind,before]));
  await adapter.prepare();
  // Read-only recheck, no await between the final read's continuation and the memory-only receipt.
  if(JSON.stringify(await read(ctx,v.query))!==before)throw new ApiError('conflict','academic report changed; reload');
  return {status:adapter.accept(key),delivery:'fake' as const,kind};
}
