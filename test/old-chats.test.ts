import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { runJobBatch } from '../src/worker/jobs';
import { fakeChat, fakeClassifier, FAKE_CHAT_COUNT } from '../src/modules/imports/old-chat-fixtures';
import { normalizePhone } from '../src/shared/phone';
import { call } from './support/harness';
import { frt, n, req, resetFamilies } from './support/families-harness';
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
const root='/imports/old-chats', local={APP_ENV:'local' as const};
const stage=(start=0,count=2)=>req('POST',root+'/fake-batches','admin',{start,count,assignee_id:'u_sales'},local);
const convert=(id:string)=>req('POST',root+'/'+id+'/convert','admin',{},local);
const run=(id:string)=>runJobBatch({...env,...local},frt,id);
beforeEach(resetFamilies);
describe('old chats: local fake foundation',()=>{
  it('generates bounded deterministic fictional chats with phone variants and no live AI',async()=>{
    const rows=Array.from({length:FAKE_CHAT_COUNT},(_,i)=>fakeChat(i));
    expect(rows).toHaveLength(1800);expect(new Set(rows.map(r=>r.external_id)).size).toBe(1800);
    expect(normalizePhone(rows[0]!.phone)).toBe(normalizePhone(rows[1]!.phone));
    expect(rows[0]!.phone).not.toBe(rows[1]!.phone);
    expect(await fakeClassifier.classify(rows[0]!.raw_text)).toEqual(await fakeClassifier.classify(rows[0]!.raw_text));
    expect(new Set(await Promise.all(rows.map(async r=>(await fakeClassifier.classify(r.raw_text)).category))).size).toBe(4);
    expect(()=>fakeChat(1800)).toThrow();
  });
  it('rejects nonlocal, unauthorized, unknown input and oversized batches before staging',async()=>{
    for(const APP_ENV of ['staging','production'] as const)expect((await req('POST',root+'/fake-batches','admin',{start:0,count:2,assignee_id:'u_sales'},{APP_ENV})).status).toBe(403);
    expect((await req('POST',root+'/fake-batches','sales',{start:0,count:2,assignee_id:'u_sales'},local)).status).toBe(403);
    expect((await call(frt,'POST','/api'+root+'/fake-batches',{token:'imports.manage',body:{start:0,count:2,assignee_id:'u_sales'},envOverride:local})).status).toBe(403);
    expect((await stage(0,11)).status).toBe(400);
    expect((await req('POST',root+'/fake-batches','admin',{start:0,count:2,assignee_id:'u_sales',raw_text:'not allowed'},local)).status).toBe(400);
    expect(await n('SELECT COUNT(*) AS n FROM old_chats')).toBe(0);
  });
  it('replays the same external IDs, rejects overlap atomically, classifies and converts using one card',async()=>{
    const first=await stage();expect(first.status).toBe(202);
    const replay=await stage();expect(replay.status).toBe(200);expect(replay.json).toEqual(first.json);
    expect((await stage(1,2)).status).toBe(409);
    expect(await n('SELECT COUNT(*) AS n FROM old_chats')).toBe(2);
    const [a,b]=first.json.rows;expect((await convert(a.id)).status).toBe(409);
    for(const r of [a,b]){expect(await run(r.job_id)).toBe('done');expect(await run(r.job_id)).toBe('skipped');}
    const x=await convert(a.id),y=await convert(b.id);expect(x.status).toBe(200);expect(y.status).toBe(200);expect(y.json.family_id).toBe(x.json.family_id);
    expect((await convert(a.id)).json).toEqual(x.json);
    expect(await n("SELECT COUNT(*) AS n FROM families WHERE source_key='old_chat' AND assignee_id='u_sales' AND next_step IS NOT NULL AND next_step_at IS NOT NULL")).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name='family.created'")).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM old_chats WHERE status='converted' AND family_id=?1 AND raw_text IS NOT NULL",x.json.family_id)).toBe(2);
    expect(await n("SELECT COUNT(*) AS n FROM jobs WHERE payload_json LIKE '%raw_text%'")).toBe(0);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE after_json LIKE '%raw_text%' OR before_json LIKE '%raw_text%'")).toBe(0);
    expect((await env.DB.prepare('PRAGMA foreign_key_check').all()).results).toEqual([]);
    const family=await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(x.json.family_id).first<{updated_at:string}>();
    expect((await req('POST','/families/'+x.json.family_id+'/anonymize','admin',{reason:'test_data',expected_updated_at:family!.updated_at})).status).toBe(200);
    expect(await n("SELECT COUNT(*) AS n FROM old_chats WHERE status='erased' AND raw_text IS NULL AND parent_name IS NULL AND phone_e164 IS NULL")).toBe(2);
    expect((await convert(a.id)).status).toBe(409);expect((await stage()).status).toBe(200);
  });
  it('concurrent conversions of two phone variants cannot create two families',async()=>{
    const b=await stage();const [a,c]=b.json.rows;await run(a.job_id);await run(c.job_id);
    const results=await Promise.all([convert(a.id),convert(c.id)]);
    expect(results.some(r=>r.status===200)).toBe(true);expect(results.every(r=>[200,409].includes(r.status))).toBe(true);
    const x=await convert(a.id),y=await convert(c.id);expect(x.status).toBe(200);expect(y.status).toBe(200);expect(x.json.family_id).toBe(y.json.family_id);
    expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(1);
  });
  it('fails closed on an inactive importer and refuses conversion of opt-out chats',async()=>{
    const b=await stage(4,1);expect(b.status).toBe(202);const row=b.json.rows[0];
    expect(await run(row.job_id)).toBe('done');expect((await convert(row.id)).status).toBe(409);
    const c=await stage(6,1);expect(c.status).toBe(202);
    await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_admin'").run();
    expect(await run(c.json.rows[0].job_id)).toBe('done');
    expect(await n("SELECT COUNT(*) AS n FROM old_chats WHERE status='failed' AND raw_text IS NULL")).toBe(1);
    expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(0);
  });
  it('erases unconverted rows sharing a known phone before the classifier can run',async()=>{
    const b=await stage();const [a,pending]=b.json.rows;await run(a.job_id);const x=await convert(a.id);
    const f=await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(x.json.family_id).first<{updated_at:string}>();
    expect((await req('POST','/families/'+x.json.family_id+'/anonymize','admin',{reason:'test_data',expected_updated_at:f!.updated_at})).status).toBe(200);
    expect(await run(pending.job_id)).toBe('done');expect(await n("SELECT COUNT(*) AS n FROM old_chats WHERE status='erased' AND raw_text IS NULL")).toBe(2);
    expect((await convert(pending.id)).status).toBe(409);
  });
});
