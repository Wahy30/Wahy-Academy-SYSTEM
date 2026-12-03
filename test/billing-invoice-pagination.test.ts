// QA: 57 invoices, 25 per page, must give 3 pages and all 57 rows, none missed. Newest first (id DESC), so a fresh invoice lands on page 1. Fictional data.
import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard,frt,resetFamilies } from './support/families-harness';
import { call } from './support/harness';
beforeEach(async()=>{await env.DB.batch(['payment_allocations','invoice_lines','payments','invoices'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetFamilies();});
const at=new Date(Date.now()-3600000).toISOString();
it('pages through 57 invoices at 25 per page without losing the last ones',async()=>{
  const f=(await createCard('+12125550177',{parent_name:'Fictional Parent'})).family.id,ids:string[]=[];
  for(let n=0;n<57;n++){const i=ulid();ids.push(i);await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-11-01','2026-12-01','2026-11-05','USD',1000,0,1000,'open',?3,?3)").bind(i,f,at).run();}
  const seen:string[]=[];let cursor:string|null=null,pages=0;
  while(pages<10){
    const r=await call(frt,'GET','/api/billing/invoices?limit=25'+(cursor?'&cursor='+cursor:''),{role:'admin'});expect(r.status).toBe(200);
    const j=await r.json<{rows:{id:string}[];next_cursor:string|null}>();pages++;seen.push(...j.rows.map(x=>x.id));cursor=j.next_cursor;if(!cursor)break;
  }
  expect(pages).toBe(3);expect(seen).toHaveLength(57);expect(new Set(seen).size).toBe(57);expect(seen).toEqual([...ids].sort().reverse());
});
