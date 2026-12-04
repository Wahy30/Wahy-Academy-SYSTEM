import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runJobBatch } from '../src/worker/jobs';
import { TxImpl } from '../src/worker/tx';
import { def as familiesDef } from '../src/modules/families/module';
import { oldChatCleanup } from '../src/modules/families/old-chat-service';
import { fakeChat } from '../src/modules/imports/old-chat-fixtures';
import { digest } from '../src/modules/imports/old-chat-upload-format';
import { providerClassifier } from '../src/integrations/old-chat-classifier';
import { call } from './support/harness';
import { frt, n, req, resetFamilies } from './support/families-harness';
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
const root='/imports/old-chats/upload',local={APP_ENV:'local' as const},settings='/settings/old-chats';
const example=(i:number)=>{const {phone,parent_name,raw_text}=fakeChat(i);return {phone,parent_name,raw_text};};
const data=[example(0),example(1),example(4)];
async function body(start=0,count=2){return {archive_key:await digest(data),start,total:data.length,rows:data.slice(start,start+count),assignee_id:'u_sales'};}
const upload=async(start=0,count=2)=>req('POST',root,'owner',await body(start,count),local);
const convert=(id:string)=>req('POST',root+'/'+id+'/convert','owner',{},local);
const job=(id:string)=>runJobBatch({...env,...local},frt,id);
beforeEach(async()=>{await resetFamilies();await env.DB.prepare("DELETE FROM settings WHERE key='imports.old_chats.classifier'").run();});
describe('historical archive owner-only transport',()=>{
  it('denies every non-owner role, scoped service tokens, unconfigured remote environments and oversize chunks',async()=>{
    const input=await body();
    for(const role of ['admin','sales','marketing','coordinator','teacher'] as const){
      expect((await req('POST',root,role,input,local)).status).toBe(403);
      expect((await req('GET',root,role,undefined,local)).status).toBe(403);
      expect((await req('GET',root+'/review',role,undefined,local)).status).toBe(403);
      expect((await req('POST',root+'/fictional/convert',role,{},local)).status).toBe(403);
      expect((await req('GET',settings,role,undefined,local)).status).toBe(403);
    }
    expect((await call(frt,'POST','/api'+root,{token:'imports.manage',body:input,envOverride:local})).status).toBe(403);
    expect((await call(frt,'POST','/api'+root,{token:'imports.oldChats.manage',body:input,envOverride:local})).status).toBe(403);
    for(const APP_ENV of ['staging','production'] as const)expect((await req('POST',root,'owner',input,{APP_ENV})).status).toBe(403);
    expect((await req('POST',root,'owner',{...input,total:1801},local)).status).toBe(400);
    expect((await req('POST',root,'owner',{...input,total:11,rows:Array.from({length:11},()=>example(0))},local)).status).toBe(400);
    expect((await req('POST',root,'owner',{...input,total:5,rows:Array.from({length:5},()=>({...example(0),raw_text:'x'.repeat(2000)}))},local)).status).toBe(400);
    expect((await req('POST',root,'owner',{...input,rows:[{...example(0),raw_text:'x'.repeat(2001)}]},local)).status).toBe(400);
    expect(await n('SELECT COUNT(*) AS n FROM old_chats')).toBe(0);
  });
  it('replays exact chunks, rejects gaps/overlap/different content and resumes classification/conversion',async()=>{
    expect((await upload(2,1)).status).toBe(409);
    const a=await upload();expect(a.status).toBe(202);
    expect((await upload()).json).toEqual(a.json);
    expect((await req('POST',root,'owner',{...await body(),rows:[{...example(0),raw_text:'fictional changed'},example(1)]},local)).status).toBe(409);
    expect((await upload(1,2)).status).toBe(409);
    const b=await upload(2,1);expect(b.status).toBe(202);
    expect((await req('GET',root,'owner',undefined,local)).json).toMatchObject({total:3,uploaded:3,pending:3});
    for(const row of [...a.json.rows,...b.json.rows])expect(await job(row.job_id)).toBe('done');
    const review=(await req('GET',root+'/review','owner',undefined,local)).json;
    expect(review.rows).toHaveLength(3);expect(JSON.stringify(review)).not.toContain('raw_text');expect(JSON.stringify(review)).not.toContain(data[0]!.raw_text);
    const x=await convert(a.json.rows[0].id),y=await convert(a.json.rows[1].id);expect(x.status).toBe(200);expect(y.json.family_id).toBe(x.json.family_id);
    expect((await convert(a.json.rows[0].id)).json).toEqual(x.json);expect((await convert(b.json.rows[0].id)).status).toBe(409);
    expect((await req('GET',root,'owner',undefined,local)).json).toMatchObject({uploaded:3,pending:0,classified:1,converted:2,failed:0});
    expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE instr(COALESCE(after_json,''),?1)>0 OR instr(COALESCE(before_json,''),?1)>0",data[0]!.raw_text)).toBe(0);
    expect(await n("SELECT COUNT(*) AS n FROM jobs WHERE payload_json LIKE '%raw_text%'")).toBe(0);
    const family=await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(x.json.family_id).first<{updated_at:string}>();
    expect((await req('POST','/families/'+x.json.family_id+'/anonymize','admin',{reason:'test_data',expected_updated_at:family!.updated_at})).status).toBe(200);
    expect((await upload()).status).toBe(200);expect(await n("SELECT COUNT(*) AS n FROM old_chats WHERE status='erased' AND raw_text IS NULL")).toBe(2);
    expect((await convert(a.json.rows[0].id)).status).toBe(409);
  });
  it('only allows owner settings; accepts no credentials and exposes no secret',async()=>{
    expect((await req('PATCH',settings,'admin',{provider:'fake',daily_neurons:100},local)).status).toBe(403);
    expect((await req('PATCH',settings,'owner',{provider:'fake',daily_neurons:100,api_key:'fictional-not-a-secret'},local)).status).toBe(400);
    expect((await req('PATCH',settings,'owner',{provider:'fake',daily_neurons:9001},local)).status).toBe(400);
    const saved=await req('PATCH',settings,'owner',{provider:'off',daily_neurons:100},local);expect(saved.status).toBe(200);expect(saved.json).toMatchObject({provider:'off',ready:false,test_status:'real-service test pending deployment'});
    expect(JSON.stringify(saved.json)).not.toContain('api_key');
    expect((await req('GET',settings,'owner',undefined,local)).json).toEqual(saved.json);
  });
  it('reserves daily quota atomically, defers unavailable provider and resumes next UTC day with a stub',async()=>{
    const run=vi.fn(async(_model:string,_input:{prompt:string;max_tokens:number})=>({response:'schedule_interest'}));
    const stub={...env,APP_ENV:'staging' as const,STAGING_OUTBOUND_ENABLED:'yes',OLD_CHAT_REAL_ENABLED:'yes',OLD_CHAT_FREE_PLAN_CONFIRMED:'yes',AI:{run}};
    const cfg=await req('PATCH',settings,'owner',{provider:'workers_ai',daily_neurons:50},stub);expect(cfg.status).toBe(200);
    const staged=await req('POST',root,'owner',await body(),stub);expect(staged.status).toBe(202);
    const [a,b]=staged.json.rows,day1=new Date('2026-11-28T12:00:00Z'),day2=new Date('2026-11-29T12:00:00Z');
    expect(await runJobBatch(stub,frt,a.job_id,day1)).toBe('advanced');expect(run).toHaveBeenCalledTimes(0);
    expect(await runJobBatch(stub,frt,b.job_id,day1)).toBe('done');expect(run).toHaveBeenCalledTimes(0);
    run.mockRejectedValueOnce(new Error('synthetic provider outage'));
    expect(await runJobBatch(stub,frt,a.job_id,day1)).toBe('done');expect(run).toHaveBeenCalledTimes(1);
    expect(await n("SELECT COUNT(*) AS n FROM old_chats WHERE status='pending' AND raw_text IS NOT NULL")).toBe(2);
    expect(await n("SELECT SUM(ai_reserved_neurons) AS n FROM old_chats WHERE ai_reserved_day='2026-11-28'")).toBe(50);
    const tx=new TxImpl({db:env.DB,module:familiesDef,actor:'cron:every5m',now:()=>day2,runtimeCommitOnly:true});
    await oldChatCleanup({env:stub,tx,now:day2});await tx.commitByRuntime();
    const next=await env.DB.prepare('SELECT job_id FROM old_chats WHERE id=?1').bind(a.id).first<{job_id:string}>();expect(next!.job_id).not.toBe(a.job_id);
    expect(await runJobBatch(stub,frt,next!.job_id,day2)).toBe('advanced');expect(await runJobBatch(stub,frt,next!.job_id,day2)).toBe('done');expect(run).toHaveBeenCalledTimes(2);
    expect(await n("SELECT COUNT(*) AS n FROM old_chats WHERE status='classified'")).toBe(1);
  });
  it('does not call a real service; mock binding gets only boolean signals, output is validated',async()=>{
    const raw='Fictional child Example, +12025550101 fake@example.test asks price.';
    const run=vi.fn(async(_model:string,_input:{prompt:string;max_tokens:number})=>({response:'price_question'}));
    const stub={...env,APP_ENV:'staging' as const,STAGING_OUTBOUND_ENABLED:'yes',OLD_CHAT_REAL_ENABLED:'yes',OLD_CHAT_FREE_PLAN_CONFIRMED:'yes',AI:{run}};
    const config={provider:'workers_ai' as const,daily_neurons:100};
    expect(providerClassifier({...stub,OLD_CHAT_REAL_ENABLED:undefined},config)).toBeNull();
    expect(await providerClassifier(stub,config)!.classify(raw)).toEqual({category:'price_question',priority:'warm'});
    const prompt=run.mock.calls[0]![1].prompt;for(const x of [raw,'Example','12025550101','fake@example.test'])expect(prompt).not.toContain(x);
    expect(await providerClassifier(stub,config)!.classify('ماتتواصلوش مرة تانية')).toEqual({category:'opt_out',priority:'cold'});expect(run).toHaveBeenCalledTimes(1);
    run.mockResolvedValueOnce({response:'arbitrary output'});await expect(providerClassifier(stub,config)!.classify(raw)).rejects.toThrow('old chat classifier failed');
  });
  it('تدقيق ٣١ Medium 5: الإرسال مقفول على staging ← الجاهزية أمينة (ready:false) والصف المتأجل يتوقف مش يلف في إعادة جدولة',async()=>{
    const run=vi.fn(async(_model:string,_input:{prompt:string;max_tokens:number})=>({response:'schedule_interest'}));
    const off={...env,APP_ENV:'staging' as const,OLD_CHAT_REAL_ENABLED:'yes',OLD_CHAT_FREE_PLAN_CONFIRMED:'yes',AI:{run}}; // من غير STAGING_OUTBOUND_ENABLED
    const on={...off,STAGING_OUTBOUND_ENABLED:'yes'};
    const cfg=await req('PATCH',settings,'owner',{provider:'workers_ai',daily_neurons:50},on);expect(cfg.status).toBe(200);
    const staged=await req('POST',root,'owner',await body(),on);expect(staged.status).toBe(202);
    const [a]=staged.json.rows,day1=new Date('2026-11-28T12:00:00Z');
    expect(await runJobBatch(off,frt,a.job_id,day1)).toBe('done'); // المصنف null بسبب قفل الإرسال — الجوب بيخلص من غير استدعاء
    expect(run).not.toHaveBeenCalled();
    const viewOff=await req('GET',settings,'owner',undefined,off);
    expect(viewOff.json.ready).toBe(false); // جاهزية أمينة: المحول والإعدادات والاستئناف على نفس الحكم
    const tx=new TxImpl({db:env.DB,module:familiesDef,actor:'cron:every5m',now:()=>day1,runtimeCommitOnly:true});
    await oldChatCleanup({env:off,tx,now:day1});await tx.commitByRuntime();
    expect(await env.DB.prepare('SELECT job_id,status FROM old_chats WHERE id=?1').bind(a.id).first()).toMatchObject({job_id:a.job_id,status:'pending'}); // متوقف مش لفّة
    const tx2=new TxImpl({db:env.DB,module:familiesDef,actor:'cron:every5m',now:()=>day1,runtimeCommitOnly:true});
    await oldChatCleanup({env:on,tx:tx2,now:day1});await tx2.commitByRuntime(); // لما الإرسال يتفتح، الاستئناف بيرجع
    const next=await env.DB.prepare('SELECT job_id FROM old_chats WHERE id=?1').bind(a.id).first<{job_id:string}>();
    expect(next!.job_id).not.toBe(a.job_id);
  });
  it('fail-closed على حارس الإرسال المشترك: مفتاحا old-chat مفتوحين والمحول موجود لكن STAGING_OUTBOUND_ENABLED غايب ← صفر استدعاء للمحول (مراجعة 29 #3)',async()=>{
    const run=vi.fn(async(_model:string,_input:{prompt:string;max_tokens:number})=>({response:'schedule_interest'}));
    const stub={...env,APP_ENV:'staging' as const,OLD_CHAT_REAL_ENABLED:'yes',OLD_CHAT_FREE_PLAN_CONFIRMED:'yes',AI:{run}}; // من غير STAGING_OUTBOUND_ENABLED
    const config={provider:'workers_ai' as const,daily_neurons:100};
    expect(providerClassifier(stub,config)).toBeNull(); // الحارس المشترك بيغطي المصنف كمان
    expect(run).not.toHaveBeenCalled();
  });
});
