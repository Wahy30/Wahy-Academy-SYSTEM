// Local-only dry run of eligibility. No publishing, contact permission, network, messages, content copies or persistent usage receipt.
import type { Env } from '../../worker/env';
import type { Ctx } from './service';
import { testimonialActor } from './testimonial-service';
import { eligiblePage,eligibleUse } from './testimonial-queries';
import { fields,id,scope,revision,invalid,forbidden,missing } from './testimonial-validation';
export async function listEligibleTestimonials(ctx:Ctx,input:unknown){
  await testimonialActor(ctx);const v=fields(input,['scope','after','limit']),s=scope(v.scope),after=v.after===undefined?'':id(v.after),limit=v.limit===undefined?25:v.limit;
  if(typeof limit!=='number'||!Number.isInteger(limit)||limit<1||limit>50)return invalid('invalid testimonial page');
  const rows=await eligiblePage(ctx.db,ctx.auth,s,after,limit,ctx.now.toISOString()),page=rows.slice(0,limit);
  return {rows:page,next_cursor:rows.length>limit?page[page.length-1]!.id:null};
}
export class FakeTestimonialAdapter{
  private readonly accepted=new Set<string>();
  attempts=0;
  constructor(private readonly beforeRecheck:()=>Promise<void> = async()=>{},private failures=0){}
  async prepare(){await this.beforeRecheck();}
  accept(key:string):'accepted'|'retryable'{this.attempts++;if(this.accepted.has(key))return 'accepted';if(this.failures>0){this.failures--;return 'retryable';}this.accepted.add(key);return 'accepted';}
  get acceptedCount(){return this.accepted.size;}
}
export async function simulateTestimonialUse(env:Pick<Env,'APP_ENV'|'DB'>,ctx:Ctx,consentId:unknown,input:unknown,adapter:FakeTestimonialAdapter){
  if(env.APP_ENV!=='local'||env.DB!==ctx.db||!(adapter instanceof FakeTestimonialAdapter))return forbidden();
  await testimonialActor(ctx);
  const v=fields(input,['scope','expected_revision']),key=id(consentId),s=scope(v.scope),rev=revision(v.expected_revision),at=ctx.now.toISOString();
  if(rev===0)return invalid('invalid revision');
  if(!await eligibleUse(ctx.db,ctx.auth,key,s,rev,at))return missing();
  await adapter.prepare();
  // Fresh authorization and final scoped SELECT after preflight. No await between this read's continuation and in-memory receipt.
  await testimonialActor(ctx);
  const current=await eligibleUse(ctx.db,ctx.auth,key,s,rev,at);if(!current)return missing();
  const status=adapter.accept('fake-testimonial:'+key+':'+s+':'+rev);
  return {status,consentId:key,scope:s,revision:rev,delivery:'fake' as const};
}
