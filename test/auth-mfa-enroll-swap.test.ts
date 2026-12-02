// External audit #12: confirming a code must activate the pending value that was verified, not a value swapped in meanwhile.
import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { base32Decode } from '../src/shared/totp';
import { codeFor,loginFull,resetAuth,seedUser,send } from './support/auth-harness';

beforeEach(resetAuth);
it('a pending secret replaced between verify and write is rejected, and no secret is activated',async()=>{
  const u=await seedUser('marketing'),cookie=await loginFull(u);
  const start=await send('POST','/auth/2fa/enroll',{cookie});expect(start.status).toBe(200);
  const row=()=>env.DB.prepare('SELECT totp_secret_enc,totp_pending_enc FROM users WHERE id=?1').bind(u.id).first<{totp_secret_enc:string|null;totp_pending_enc:string|null}>();
  const code=await codeFor(base32Decode(start.json.secret));
  const real=env.DB,db=Object.create(real) as D1Database;db.prepare=real.prepare.bind(real);
  let n=0,swapped:string|null=null;
  db.batch=async stmts=>{
    if(++n===1){
      await new Promise(r=>setTimeout(r,5));
      expect((await send('POST','/auth/2fa/enroll',{cookie})).status).toBe(200);
      swapped=(await row())!.totp_pending_enc;
    }
    return real.batch(stmts);
  };
  const r=await send('POST','/auth/2fa/enroll/confirm',{cookie,body:{code},envOverride:{DB:db}});
  expect(r.status).toBe(401);
  expect(await row()).toEqual({totp_secret_enc:null,totp_pending_enc:swapped});
},120000);
