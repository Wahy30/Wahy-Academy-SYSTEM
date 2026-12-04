// ChatGPT M208-M01: the shared newest-first listRows helper also serves payments; invoices had coverage, payments did not.
// Fictional data: 57 receipts (payments and refunds mixed) across two families, 25 per page, no omitted or duplicated rows, id DESC, family filter exact.
import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard,frt,resetFamilies } from './support/families-harness';
import { call } from './support/harness';
beforeEach(async()=>{await env.DB.batch(['payment_allocations','invoice_lines','payments','invoices'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetFamilies();});
const at=new Date(Date.now()-3600000).toISOString(),hash=(n:number)=>String(n).padStart(64,'0');
it('pages through 57 receipts at 25 per page, newest first, payments and refunds, with an exact family filter',async()=>{
  const a=(await createCard('+12125550178',{parent_name:'Fictional Parent A'})).family.id;
  const b=(await createCard('+12125550179',{parent_name:'Fictional Parent B'})).family.id;
  const ids:string[]=[],bIds:string[]=[];
  for(let n=0;n<57;n++){
    const i=ulid(),kind=n%3===2?'refund':'payment';ids.push(i);
    await env.DB.prepare("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,created_at,created_by,updated_at) VALUES(?1,?2,?3,1000,'USD','2026-11-01T10:00:00.000Z',?4,?5,NULL,?6,'user:u_admin',?6)").bind(i,a,kind,hash(n+1),hash(n+1000),at).run();
  }
  for(let n=0;n<5;n++){
    const i=ulid();bIds.push(i);
    await env.DB.prepare("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,created_at,created_by,updated_at) VALUES(?1,?2,'payment',500,'USD','2026-11-01T10:00:00.000Z',?3,?4,NULL,?5,'user:u_admin',?5)").bind(i,b,hash(n+100),hash(n+2000),at).run();
  }
  async function page(path:string){
    const r=await call(frt,'GET',path,{role:'admin'});expect(r.status).toBe(200);
    return r.json<{rows:{id:string;kind:string;amount:number}[];next_cursor:string|null}>();
  }
  const seen:string[]=[];let cursor:string|null=null,pages=0,kinds=new Set<string>();
  while(pages<10){
    const j=await page('/api/billing/payments?limit=25'+(cursor?'&cursor='+cursor:''));pages++;
    seen.push(...j.rows.map(x=>x.id));for(const row of j.rows)kinds.add(row.kind);
    cursor=j.next_cursor;if(!cursor)break;
  }
  expect(pages).toBe(3);expect(seen).toHaveLength(62);expect(new Set(seen).size).toBe(62);
  expect(seen).toEqual([...ids,...bIds].sort().reverse());expect(kinds.has('payment')).toBe(true);expect(kinds.has('refund')).toBe(true);
  // Family filter: only that family's rows, still newest-first, across page boundaries.
  const seenA:string[]=[];cursor=null;pages=0;
  while(pages<10){
    const j=await page('/api/billing/payments?limit=25&family_id='+a+(cursor?'&cursor='+cursor:''));pages++;
    seenA.push(...j.rows.map(x=>x.id));cursor=j.next_cursor;if(!cursor)break;
  }
  expect(pages).toBe(3);expect(seenA).toHaveLength(57);expect(new Set(seenA).size).toBe(57);
  expect(seenA).toEqual([...ids].sort().reverse());expect(seenA.some(id=>bIds.includes(id))).toBe(false);
  // Amounts survive pagination untouched.
  const first=await page('/api/billing/payments?limit=25');expect(first.rows.every(r=>r.amount===1000||r.amount===500)).toBe(true);
});
