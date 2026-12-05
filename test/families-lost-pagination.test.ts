// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional data only; real HTTP reads and creation routes.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { b64url } from '../src/shared/crypto';
import { createCard, past, req, resetFamilies } from './support/families-harness';
beforeEach(resetFamilies);
const path = '/families/lost';
const token = (value: unknown) => b64url(new TextEncoder().encode(JSON.stringify(value)));

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('lost families uses three overdue-first pages with equal timestamps, exact scoped total and unchanged role grants', async () => {
  const ids: string[] = [], own: string[] = [], older = past(3), tied = past(2);
  for (let i=0;i<5;i++) {
    const card=await createCard('+121255501'+(80+i), {assignee_id:i%2===0?'u_sales':'u_sales2'});
    ids.push(card.family.id); if(i%2===0) own.push(card.family.id);
    // Simulate elapsed time as in families.test.ts; future next steps cannot be overdue at creation.
    await env.DB.prepare('UPDATE families SET next_step_at=?2 WHERE id=?1').bind(card.family.id,i===0?older:tied).run();
  }
  await createCard('+12125550185'); // still has a future next step
  const ordered = [ids[0]!, ...ids.slice(1).sort()], ownOrdered = ordered.filter(id => own.includes(id));
  for(const role of ['owner','admin','marketing','coordinator','sales'] as const) {
    const expected=role==='sales'?ownOrdered:ordered, seen:string[]=[];
    let cursor:string|null=null;
    for(let i=0;i<Math.ceil(expected.length/2);i++) {
      const res=await req('GET',path+'?limit=2'+(cursor?'&cursor='+encodeURIComponent(cursor):''),role);
      expect(res.status).toBe(200);expect(res.json.total).toBe(expected.length);
      const page=res.json.families.map((f:{id:string})=>f.id);
      expect(page).toEqual(expected.slice(i*2,i*2+2)); seen.push(...page);
      cursor=res.json.next_cursor;
      expect(cursor).toBe(i*2+2<expected.length?token([tied,page[page.length-1]]):null);
      for(const f of res.json.families) {expect(f.lost_reason).toBe('next_step_overdue');expect(f).not.toHaveProperty('primary_phone');}
    }
    expect(seen).toEqual(expected);expect(new Set(seen).size).toBe(expected.length);
    const def=await req('GET',path,role);expect(def.status).toBe(200);
    expect(def.json).toMatchObject({total:expected.length,next_cursor:null});
    expect(def.json.families.map((f:{id:string})=>f.id)).toEqual(expected);
  }
  expect((await req('GET',path,'teacher')).status).toBe(403);
  expect((await req('GET',path,null)).status).toBe(401);
  const empty=await req('GET',path+'?cursor='+token([null,'7'+'Z'.repeat(25)]),'sales');
  expect(empty).toEqual({status:200,json:{families:[],next_cursor:null,total:own.length}});
},120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('lost families rejects malformed cursors and invalid limits using the existing limit policy', async () => {
  const id='0'.repeat(26), at=past();
  for(const cursor of ['', 'junk', id, token([at,id])+'=', token([at,id])+'\n', 'A'.repeat(129), b64url(new Uint8Array([255])),
    token([at,id,'extra']), token({at,id}), token([at]), token([false,id]), token([at,123]), token([at,'8'+'0'.repeat(25)]),
    token([at,'0'+'I'.repeat(25)]), token(['2026-02-30T00:00:00.000Z',id]), token(['2026-01-01',id]), token([null,id])+'!']) {
    expect(await req('GET',path+'?cursor='+encodeURIComponent(cursor),'admin')).toMatchObject({status:400,json:{error:{code:'validation',message:'مؤشر الصفحة مش صالح. ارجع لأول القائمة وافتح الصفحة تاني.'}}});
  }
  for(const limit of ['0','-1','1.5','101','junk'])expect(await req('GET',path+'?limit='+limit,'admin')).toMatchObject({status:400,json:{error:{code:'validation'}}});
  expect(await req('GET',path+'?limit=100','admin')).toEqual({status:200,json:{families:[],next_cursor:null,total:0}});
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('lost families pages null next steps last, including a cursor within the null group', async () => {
  const dated:string[]=[], undated:string[]=[], at=past(2);
  for(let i=0;i<6;i++) {
    const card=await createCard('+121255501'+(60+i), {assignee_id:i<3?'u_sales':'u_sales2'});
    (i<3?dated:undated).push(card.family.id);
    if(i<3) await env.DB.prepare('UPDATE families SET next_step_at=?2 WHERE id=?1').bind(card.family.id,at).run();
  }
  await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_sales2'").run();
  // 0007_families.sql:30 is NOT NULL; emulate nullable legacy rows in an isolated test-only view.
  // Keep the real HTTP route, scope, count and SQL; restore the actual table even if an assertion fails.
  await env.DB.batch([
    env.DB.prepare('ALTER TABLE families RENAME TO lost_fixture_families'),
    env.DB.prepare(`CREATE VIEW families AS SELECT id, parent_name, source_key, stage_key, next_step,
      CASE WHEN assignee_id='u_sales2' THEN NULL ELSE next_step_at END AS next_step_at,
      assignee_id, deleted_at, anonymized_at, contact_opt_out FROM lost_fixture_families`),
  ]);
  try {
    const expected=[...dated.sort(),...undated.sort()], seen:string[]=[];
    let cursor:string|null=null;
    for(let i=0;i<3;i++) {
      const res=await req('GET',path+'?limit=2'+(cursor?'&cursor='+encodeURIComponent(cursor):''),'admin');
      expect(res.status).toBe(200);expect(res.json.total).toBe(6);
      const page=res.json.families.map((f:{id:string})=>f.id);
      expect(page).toEqual(expected.slice(i*2,i*2+2));seen.push(...page);
      for(const f of res.json.families) {
        const isNull=undated.includes(f.id);
        expect(f.next_step_at).toBe(isNull?null:at);
        expect(f.lost_reason).toBe(isNull?'assignee_inactive':'next_step_overdue');
      }
      cursor=res.json.next_cursor;
      expect(cursor).toBe(i===2?null:token([i===0?at:null,page[1]]));
    }
    expect(seen).toEqual(expected);expect(new Set(seen).size).toBe(6);
    const scoped=await req('GET',path+'?limit=100','sales');
    expect(scoped.status).toBe(200);expect(scoped.json.total).toBe(3);
    expect(scoped.json.families.map((f:{id:string})=>f.id)).toEqual(dated);
  } finally {
    await env.DB.batch([env.DB.prepare('DROP VIEW families'),env.DB.prepare('ALTER TABLE lost_fixture_families RENAME TO families')]);
  }
},120000);
