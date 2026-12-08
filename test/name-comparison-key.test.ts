// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional fixtures only. Comparison keys are transient; stored display names and SQL identity constraints are unchanged.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import { nameComparisonKey,normalizedText } from '../src/shared/text';
import { runJobBatch } from '../src/worker/jobs';
import { frt,req,resetFamilies,n } from './support/families-harness';

it('folds Unicode case and Turkish dotted I for comparison only, after existing cleanup and NFC',()=>{
  for(const value of ['okapi élan','Okapi Élan','OKAPI ÉLAN','Okapi E\u0301lan','  OKAPI   E\u0301LAN  '])expect(nameComparisonKey(value)).toBe('okapi élan');
  for(const value of ['İ','I\u0307','I','i','i\u0307'])expect(nameComparisonKey(value)).toBe('i');
  expect(nameComparisonKey('ı')).toBe('ı');
  expect(nameComparisonKey('İ\u0301')).toBe('í');
  expect(nameComparisonKey('É')).not.toBe(nameComparisonKey('E'));
  expect(normalizedText('Okapi E\u0301lan İ','name',120,true)).toBe('Okapi Élan İ');
});

it('does not merge Arabic alef, ta marbuta, ya variants or strip their accents',()=>{
  for(const group of [['ا','أ','إ','آ'],['ة','ه','ت'],['ي','ى','ی'],['ع','عَ']]){
    expect(group.map(nameComparisonKey)).toEqual(group);
    expect(new Set(group.map(nameComparisonKey)).size).toBe(group.length);
  }
});

it('manual and imported teacher duplicates use the shared key without rewriting display names',async()=>{
  await resetFamilies();
  const fields={gender:'female',max_weekly_minutes:600},create=(name:string,extra:Record<string,unknown>={})=>req('POST','/teachers','admin',{...fields,name,...extra});
  const first=await create('Okapi Élan');expect(first.status).toBe(201);const id=first.json.teacher.id;
  const legacy='Okapi E\u0301lan';
  await env.DB.prepare('UPDATE teachers SET name=?2 WHERE id=?1').bind(id,legacy).run();
  // قرار المالك 8 ديسمبر: الرسالة عربية، والإشارة في `reason`.
  expect(await create('okapi élan')).toMatchObject({status:409,json:{error:{code:'conflict',reason:'possible_duplicate',message:'فيه سجل موجود بنفس البيانات. راجع الاسم أو الرقم قبل ما تحفظ.'}}});
  const session=await req('POST','/imports','admin',{});expect(session.status).toBe(201);
  const staged=await req('POST','/imports/'+session.json.id+'/teachers','admin',{row_number:1,cells:{...fields,name:'OKAPI ÉLAN'}});
  expect(staged.status).toBe(202);expect(await runJobBatch(env,frt,staged.json.job_id)).toBe('done');
  expect(await env.DB.prepare('SELECT status,reason_key FROM import_teacher_rows WHERE id=?1').bind(staged.json.id).first()).toEqual({status:'failed',reason_key:'duplicate_or_ambiguous_teacher'});
  expect(await n('SELECT COUNT(*) AS n FROM teachers')).toBe(1);
  expect(await env.DB.prepare('SELECT name FROM teachers WHERE id=?1').bind(id).first()).toEqual({name:legacy});
  const confirmed=await create('OKAPI ÉLAN',{confirm_duplicate:true});expect(confirmed.status).toBe(201);
  expect(await env.DB.prepare('SELECT name FROM teachers WHERE id=?1').bind(confirmed.json.teacher.id).first()).toEqual({name:'OKAPI ÉLAN'});
});
