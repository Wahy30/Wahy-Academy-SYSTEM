import { existsSync,readFileSync } from 'node:fs';
import { describe,it,expect,vi,afterEach } from 'vitest';
import { api } from '../api';
import { CREATE_CONFLICTS,CONFIRM_CONFLICTS } from '../../modules/billing/ui/invoice/client';
const root='src/modules/billing/',integrated=existsSync(root+'finance-api.ts')||existsSync(root+'finance-invoice.ts');
const cases=[['finance-invoice.ts','invoice draft replay differs',CREATE_CONFLICTS],['invoice-issuance.ts','invoice period already issued',CONFIRM_CONFLICTS]] as const;
afterEach(()=>vi.unstubAllGlobals());
describe('invoice conflict message contract',()=>{
  it.each(cases)('maps %s / %s to fixed Arabic only',async(_file,detail,map)=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({error:{code:'conflict',message:detail}}),{status:409})));
    await expect(api('POST','/billing/invoice-drafts',{},undefined,map)).rejects.toMatchObject({status:409,code:'conflict',safeConflictMessage:(map as Readonly<Record<string,string>>)[detail]});
  });
  it.skipIf(!integrated).each(cases)('pins server source %s / %s (integration only)',(file,detail,map)=>{
    expect(Object.hasOwn(map,detail)).toBe(true);expect(readFileSync(root+file,'utf8')).toContain("conflict('"+detail+"')");
  });
});
