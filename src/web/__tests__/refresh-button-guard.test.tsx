import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { expect, it } from 'vitest';
// قرار 8 ديسمبر 2026: «تحديث» فعل واحد بكومبوننت واحد (RefreshButton). أي زرار نصه فيه «تحديث» برا الكومبوننت بيفشل هنا،
// إلا الاستثناءات المسمّاة تحت: أفعال مركّبة (أول صفحة + تحديث) مش تحديث بس. كل استثناء له سبب مكتوب.
const root=join(__dirname,'..','..');
const EXCEPTIONS:Record<string,string>={
  'modules/imports/ui/OldChats.tsx|أول صفحة / تحديث':'فعل مركّب: يرجع لأول صفحة ويحدّث',
  'modules/imports/ui/MappingEditor.tsx|فتح / تحديث التقرير':'فعل مركّب: يفتح التقرير أو يحدّثه',
  'modules/imports/ui/ImportReport.tsx|تحديث / أول صفحة':'فعل مركّب: يرجع لأول صفحة ويحدّث',
  // مؤقت (٨ ديسمبر ٢٠٢٦): Users.tsx ملف وكيل الصلاحيات agent-01M99HR99GZVDW6SMCQCS0V9QN. «تحديث البيانات» بعد تعارض حفظ، بسببها. تتحوّل بعد ما يسلّم.
  'modules/core/ui/Users.tsx|تحديث البيانات':'مؤقت: ملف ماسكه agent-01M99HR99GZVDW6SMCQCS0V9QN (٨ ديسمبر ٢٠٢٦)',
};
function walk(d:string):string[]{return readdirSync(d).flatMap(n=>{const p=join(d,n);return statSync(p).isDirectory()?(n==='__tests__'||n==='node_modules'?[]:walk(p)):p.endsWith('.tsx')?[p]:[];});}
export function offenders(){
  const out:string[]=[];
  for(const f of walk(join(root,'modules')).concat(walk(join(root,'web')))){
    const rel=relative(root,f).split(sep).join('/');if(rel==='web/actions/RefreshButton.tsx')continue;
    const s=readFileSync(f,'utf8');
    const labels=[...s.matchAll(/label="([^"]*تحديث[^"]*)"/g)].map(m=>m[1]!),texts=[...s.matchAll(/<button\b[^>]*>([^<{]*تحديث[^<{]*)<\/button>/g)].map(m=>m[1]!.trim());
    for(const t of [...labels,...texts]) if(!(rel+'|'+t in EXCEPTIONS)) out.push(rel+'|'+t);
  }
  return out;
}
it('no refresh button outside RefreshButton except the named composite actions',()=>{expect(offenders()).toEqual([]);});
it('every named exception still exists (a stale exception hides nothing)',()=>{
  for(const k of Object.keys(EXCEPTIONS)){const[f,t]=k.split('|');expect(readFileSync(join(root,f!),'utf8'),k).toContain(t!);}
});
