import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import { startClock } from './clock';
import { SEED,createSimulationApi,seedAcademy } from './seed';
import { normalWorkflow } from './workflow';
import { checkWorkflow,workflowMetrics } from './workflow-invariants';
import type { Finding } from './invariants';

it('F2: normal funnel with supported inexpensive edge scenarios',async()=>{
  const clock=startClock(),findings:Finding[]=[];
  let metrics:Awaited<ReturnType<typeof workflowMetrics>>|null=null, edgeMetrics:Record<string,number|string>={};
  try{
    const api=createSimulationApi(clock.now),academy=await seedAcademy(api,clock.now);
    const result=await normalWorkflow(api,academy,env.DB,clock);
    findings.push(...result.findings);edgeMetrics=result.edgeMetrics;
    metrics=await workflowMetrics(env.DB);findings.push(...await checkWorkflow(env.DB,result,metrics));
  }catch(error){findings.push({id:'SIM-F-021',check:'unexpected F2 harness error',evidence:error instanceof Error?error.message:String(error)});}
  finally{clock.restore();}
  console.log(JSON.stringify({phase:'F2',seed:SEED,metrics,edgeMetrics,findings,missingPaths:[{id:'SIM-F-022',check:'refund request missing path',evidence:'billing/module.ts has payment and payment-request routes, no refund request route; billing/service.ts explicitly excludes refunds'},{id:'SIM-F-023',check:'invoice issuing/overdue missing path',evidence:'billing/module.ts exposes GET invoices only; billing/service.ts explicitly excludes invoice issuing; no automatic overdue workflow'}]}));
  expect(findings,JSON.stringify(findings)).toEqual([]);
},600_000);
