// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional HTTP fixtures; both ends of a referral must satisfy the existing families.write scope.
import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard,n,req,resetFamilies } from './support/families-harness';
import { expectErrorBody } from './support/reason-body';
import { REASON_TEXT } from '../src/shared/reason-text';
beforeEach(resetFamilies);
const post=(referrer_family_id:string,referred_family_id:string)=>req('POST','/referrals','sales',{referrer_family_id,referred_family_id});
// عقد جسم الخطأ (قرار أحمد 4 ديسمبر): code + نص عربي + التفصيل الإنجليزي في details.detail
const missing=(r:{status:number;json:unknown})=>{expect(r.status).toBe(404);expectErrorBody(r.json,'not_found','family not found');};
const counts=async()=>Promise.all(['referrals','audit_log','events'].map(table=>n('SELECT COUNT(*) AS n FROM '+table)));
it('sales can link only families in own scope; missing and out-of-scope endpoints are indistinguishable',async()=>{
  const a=await createCard('+12025550180'),b=await createCard('+12025550181'),outside=await createCard('+12025550182',{assignee_id:'u_sales2'});
  const A=a.family.id,B=b.family.id,X=outside.family.id,unknown=ulid(),before=await counts();
  expect(await req('GET','/families/'+A,'sales')).toMatchObject({status:200});
  missing(await req('GET','/families/'+X,'sales'));
  missing(await post(unknown,B));
  missing(await post(X,B));
  missing(await post(A,unknown));
  missing(await post(A,X));
  expect(await counts()).toEqual(before);
  const ok=await post(A,B);expect(ok.status).toBe(201);expect(ok.json.referral).toMatchObject({referrer_family_id:A,referred_family_id:B,reward_status:'open'});
  const stable=await counts();
  {const r=await post(B,A);expect(r.status).toBe(409);expectErrorBody(r.json,'conflict',REASON_TEXT.referral_cycle);}
  expect(await counts()).toEqual(stable);
  expect(await n('SELECT COUNT(*) AS n FROM referrals WHERE deleted_at IS NULL')).toBe(1);
  // The existing all-scope admin can still connect families assigned to different sales staff.
  expect((await req('POST','/referrals','admin',{referrer_family_id:A,referred_family_id:X})).status).toBe(201);
});
it('referral scope is still required at commit if assignment changes',async()=>{
  const a=await createCard('+12025550183'),b=await createCard('+12025550184'),A=a.family.id,B=b.family.id,before=await counts();
  const real=env.DB,db=Object.create(real) as D1Database;db.prepare=real.prepare.bind(real);
  let batches=0;
  db.batch=async stmts=>{
    if(++batches===1)await real.prepare("UPDATE families SET assignee_id='u_sales2' WHERE id=?1").bind(A).run();
    return real.batch(stmts);
  };
  const r=await req('POST','/referrals','sales',{referrer_family_id:A,referred_family_id:B},{DB:db});
  expect(batches).toBe(1);expect(r).toMatchObject({status:409,json:{error:{code:'conflict'}}});
  expect(await counts()).toEqual(before);
});
