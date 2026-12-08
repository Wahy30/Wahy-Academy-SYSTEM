// بحث الطفل (قرار ٤/٤): خانة واحدة في شاشة الأسر بتدوّر في اسم الأسرة واسم الطفل مع بعض.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { createCard, req, resetFamilies } from './support/families-harness';

beforeEach(resetFamilies);

const addChild = (familyId: string, id: string, name: string) =>
  env.DB.prepare("INSERT INTO children(id,family_id,name,birth_year,level_key,created_at,updated_at) VALUES(?1,?2,?3,2015,'beginner','2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z')").bind(id, familyId, name).run();

describe('بحث باسم الطفل', () => {
  it('returns the family row with the matched child, and a family-name match has no child', async () => {
    const a = await createCard('+12125550200');
    await addChild(a.family.id, 'child-seif', 'سيف');
    const byChild = await req('GET', '/families?name=' + encodeURIComponent('سيف'), 'admin');
    expect(byChild.status).toBe(200);
    expect(byChild.json.families).toHaveLength(1);
    expect(byChild.json.families[0]).toMatchObject({ id: a.family.id, matched_child: 'سيف' });
    const byFamily = await req('GET', '/families?name=' + encodeURIComponent('Fake'), 'admin');
    expect(byFamily.json.families[0]).toMatchObject({ id: a.family.id, matched_child: null });
  });

  // مراجعة ٧ ديسمبر ٢٠٢٦: `?search=` كان بيتجاهل بصمت ويرجّع كل الأسر (نفس نتيجة أي نص عشوائي).
  // بقى اسم بديل لـ`name` بنفس البحث بالظبط، مش بحث تاني.
  it('accepts search as an alias for name instead of ignoring it', async () => {
    const a = await createCard('+12125550202');
    await addChild(a.family.id, 'child-nour', 'نور');
    const alias = await req('GET', '/families?search=' + encodeURIComponent('نور'), 'admin');
    const direct = await req('GET', '/families?name=' + encodeURIComponent('نور'), 'admin');
    expect(alias.json).toEqual(direct.json);
    expect(alias.json.families.map((f: { id: string }) => f.id)).toEqual([a.family.id]);
    expect((await req('GET', '/families?search=zzzz', 'admin')).json.families).toEqual([]);
  });

  it('normalizes the child name the same way as the family name', async () => {
    const a = await createCard('+12125550201');
    await addChild(a.family.id, 'child-ahmed', 'أحمد');
    const r = await req('GET', '/families?name=' + encodeURIComponent('احمد'), 'admin');
    expect(r.json.families.map((f: { id: string }) => f.id)).toEqual([a.family.id]);
  });

  it('matches the same box by the last digits of the mobile number, with the phones permission only', async () => {
    const a = await createCard('+12125550203');
    await addChild(a.family.id, 'child-omar', 'عمر');
    const byDigits = await req('GET', '/families?name=' + encodeURIComponent('0203'), 'admin');
    expect(byDigits.json.families.map((f: { id: string }) => f.id)).toEqual([a.family.id]);
    const noPhones = await req('GET', '/families?name=' + encodeURIComponent('0203'), 'marketing');
    expect(noPhones.json.families).toHaveLength(0);
  });

  it('never returns an anonymized family through a child match', async () => {
    const a = await createCard('+12125550202');
    await addChild(a.family.id, 'child-hidden', 'يوسف');
    const stamp = (await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(a.family.id).first<{ updated_at: string }>())!.updated_at;
    const erased = await req('POST', '/families/' + a.family.id + '/anonymize', 'admin', { reason: 'erasure_request', expected_updated_at: stamp });
    expect(erased.status).toBe(200);
    const r = await req('GET', '/families?name=' + encodeURIComponent('يوسف'), 'admin');
    expect(r.json.families).toHaveLength(0);
  });
});
