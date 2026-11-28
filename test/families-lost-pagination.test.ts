// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional data only; real HTTP reads and creation routes.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { createCard, past, req, resetFamilies } from './support/families-harness';
beforeEach(resetFamilies);
const path = '/families/lost';

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('lost families uses three newest-first pages, exact scoped total and unchanged role grants', async () => {
  const ids: string[] = [], own: string[] = [];
  for (let i=0;i<5;i++) {
    const card=await createCard('+121255501'+(80+i), {assignee_id:i%2===0?'u_sales':'u_sales2'});
    ids.push(card.family.id); if(i%2===0) own.push(card.family.id);
    // Simulate elapsed time as in families.test.ts; future next steps cannot be overdue at creation.
    await env.DB.prepare('UPDATE families SET next_step_at=?2 WHERE id=?1').bind(card.family.id,past(i+1)).run();
  }
  await createCard('+12125550185'); // still has a future next step
  ids.sort().reverse(); own.sort().reverse();
  for(const role of ['owner','admin','marketing','coordinator','sales'] as const) {
    const expected=role==='sales'?own:ids, seen:string[]=[];
    let cursor:string|null=null;
    for(let i=0;i<Math.ceil(expected.length/2);i++) {
      const res=await req('GET',path+'?limit=2'+(cursor?'&cursor='+encodeURIComponent(cursor):''),role);
      expect(res.status).toBe(200);expect(res.json.total).toBe(expected.length);
      const page=res.json.families.map((f:{id:string})=>f.id);
      expect(page).toEqual(expected.slice(i*2,i*2+2)); seen.push(...page);
      cursor=res.json.next_cursor;
      expect(cursor).toBe(i*2+2<expected.length?page[page.length-1]:null);
      for(const f of res.json.families) {expect(f.lost_reason).toBe('next_step_overdue');expect(f).not.toHaveProperty('primary_phone');}
    }
    expect(seen).toEqual(expected);expect(new Set(seen).size).toBe(expected.length);
    const def=await req('GET',path,role);expect(def.status).toBe(200);
    expect(def.json).toMatchObject({total:expected.length,next_cursor:null});
    expect(def.json.families.map((f:{id:string})=>f.id)).toEqual(expected);
  }
  expect((await req('GET',path,'teacher')).status).toBe(403);
  expect((await req('GET',path,null)).status).toBe(401);
  const empty=await req('GET',path+'?cursor='+ '0'.repeat(26),'sales');
  expect(empty).toEqual({status:200,json:{families:[],next_cursor:null,total:own.length}});
},120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('lost families rejects malformed cursors and invalid limits using the existing limit policy', async () => {
  for(const cursor of ['','junk','A'.repeat(26),'0'+'I'.repeat(25),'0'.repeat(26)+'\n']) {
    expect(await req('GET',path+'?cursor='+encodeURIComponent(cursor),'admin')).toMatchObject({status:400,json:{error:{code:'validation',message:'مؤشر الصفحة غير صالح'}}});
  }
  for(const limit of ['0','-1','1.5','101','junk'])expect(await req('GET',path+'?limit='+limit,'admin')).toMatchObject({status:400,json:{error:{code:'validation'}}});
  expect(await req('GET',path+'?limit=100','admin')).toEqual({status:200,json:{families:[],next_cursor:null,total:0}});
});
