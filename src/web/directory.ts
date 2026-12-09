// أسماء للعرض بدل الأكواد في الجداول: المدرسين والأسر وأطفالها، بنفس صلاحيات الحساب (قراءة بس).
// لو الحساب مش مسموحله أو الطلب فشل، الجدول بيرجع يعرض الكود زي ما كان.
import { useEffect, useMemo, useState } from 'react';
import { api, apiSessionGeneration, type Me } from './api';
import { can, permissionScope } from './access';

export interface FamilyName { parent_name: string | null; children: Record<string, string> }
export interface Directory { teacherList: () => { id: string; name: string }[]; teacher: (id: string | null | undefined) => string | null; family: (id: string | null | undefined) => FamilyName | null; child: (familyId: string | null | undefined, childId: string | null | undefined) => string | null; teachersReady: boolean; /** الأسماء لسه بتيجي — «مش متاح» قبل كده بيكذب على الموظف (٩ ديسمبر ٢٠٢٦). */ familiesReady: boolean }

const MAX_FAMILIES = 100;
// Short-lived cache: entries expire after CACHE_TTL_MS and a new login/logout session never reuses them, so a permission change shows up within seconds.
const CACHE_TTL_MS = 30_000;
const cache = new Map<string, { at: number; p: Promise<unknown> }>();
const once = <T,>(key: string, load: () => Promise<T>): Promise<T> => {
  const k = apiSessionGeneration() + '|' + key, hit = cache.get(k);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.p as Promise<T>;
  const p = load(); cache.set(k, { at: Date.now(), p }); p.catch(() => cache.delete(k));
  return p;
};
// آخر أسماء اتحلت (للمستخدم والجلسة دي): لما الشاشة تتعمل mount من جديد (مثلًا بعد تأجيل حصة) الأسماء تظهر فورًا
// بدل «أسرة أخرى» / «مدرس غير متاح» لحد ما الطلب يرجع. production بس عشان الاختبارات ماتتأثرش ببعض.
const known = { teachers: new Map<string, Record<string, string>>(), families: new Map<string, Record<string, FamilyName>>() };
const keep = import.meta.env.MODE === 'production';
const skey = (me: Me | undefined) => apiSessionGeneration() + '|' + (me?.user.id ?? '');
const rec = (v: unknown): Record<string, unknown> | null => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null;

async function loadTeachers(me: Me): Promise<Record<string, string>> {
  const data = rec(await once('t:' + me.user.id, () => api<unknown>('GET', '/teachers')));
  const out: Record<string, string> = {};
  for (const t of Array.isArray(data?.teachers) ? data.teachers : []) { const r = rec(t); if (r && typeof r.id === 'string' && typeof r.name === 'string') out[r.id] = r.name; }
  return out;
}
/** One batched call (first names only, scope-filtered by the server). Ids missing from the answer are out of this account's scope. */
async function loadFamilies(me: Me, ids: string[]): Promise<Record<string, FamilyName>> {
  if (!ids.length) return {}; // Defensive: an empty batch never reaches the network or cache.
  const data = rec(await once('fn:' + me.user.id + ':' + [...ids].sort().join(','), () => api<unknown>('GET', '/families/names?ids=' + ids.map(encodeURIComponent).join(','))));
  const out: Record<string, FamilyName> = {};
  const names = rec(data?.names);
  for (const id of ids) {
    const f = rec(names?.[id]);
    if (!f) continue;
    const children: Record<string, string> = {};
    const kids = rec(f.children);
    for (const [cid, nm] of Object.entries(kids ?? {})) if (typeof nm === 'string' && nm) children[cid] = nm;
    out[id] = { parent_name: typeof f.parent_name === 'string' && f.parent_name ? f.parent_name : null, children };
  }
  return out;
}

export function useDirectory(me: Me | undefined, familyIds: (string | null | undefined)[], needTeachers = true): Directory {
  const teachersAllowed = !!me && needTeachers && can(me, 'teachers.read') && permissionScope(me, 'teachers.read') === 'all';
  const familiesAllowed = !!me && can(me, 'families.read');
  const ids = useMemo(() => familiesAllowed ? [...new Set(familyIds.filter((x): x is string => typeof x === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x)))].slice(0, MAX_FAMILIES) : [], [familiesAllowed, familyIds.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const [teachers, setTeachersRaw] = useState<Record<string, string>>(() => (keep && known.teachers.get(skey(me))) || {});
  const [tDone, setTDone] = useState(() => !!(keep && known.teachers.get(skey(me))));
  const setTeachers = (t: Record<string, string>) => { if (keep) known.teachers.set(skey(me), t); setTeachersRaw(t); };
  const [families, setFamilies] = useState<Record<string, FamilyName>>(() => (keep && known.families.get(skey(me))) || {});
  // ٩ ديسمبر ٢٠٢٦: القوايم كانت بتقول «مش متاح» لأول ثانية وهي لسه بتحمّل. العلم ده بيخليها تقول «بيتحمّل».
  const [fDone, setFDone] = useState(() => !!(keep && known.families.get(skey(me))));
  useEffect(() => {
    if (!teachersAllowed) return;
    let live = true;
    loadTeachers(me!).then(t => { if (live) { setTeachers(t); setTDone(true); } }, () => { if (live) setTDone(true); });
    return () => { live = false; };
  }, [teachersAllowed, me]);
  useEffect(() => {
    if (!ids.length) return;
    let live = true;
    setFDone(false);
    loadFamilies(me!, ids).then(f => { if (live) { /* ids the server left out are removed, not kept from an older answer */ setFamilies(old => { const next = { ...old }; for (const id of ids) delete next[id]; const merged = { ...next, ...f }; if (keep) known.families.set(skey(me), merged); return merged; }); setFDone(true); } }, () => { if (live) setFDone(true); });
    return () => { live = false; };
  }, [ids, me]);
  return {
    teacherList: () => Object.entries(teachers).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'ar')),
    teachersReady: !teachersAllowed || tDone,
    // مش مسموحله يقرا الأسر = مفيش أسماء هتيجي أبدًا، فالحقيقة «مش متاح» مش «بيتحمّل».
    familiesReady: !familiesAllowed || !ids.length || fDone,
    teacher: id => (id && teachers[id]) || null,
    family: id => (ids.length && id && families[id]) || null,
    child: (fid, cid) => (ids.length && fid && cid && families[fid]?.children[cid]) || null,
  };
}
export const shortId = (id: string | null | undefined) => id ? '…' + id.slice(-6) : 'مش متاح';
