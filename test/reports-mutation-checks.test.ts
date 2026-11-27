// Isolated CHECK expressions read from installed SQLite definitions. A predicate flip is not an end-to-end mutant kill.
import { expect,it } from 'vitest';
import { schemas,sql,checks,rel,evaluate } from './support/reports-mutation-oracles';
for(const {table,row,bads} of schemas){
 it('RM-C '+table+' CHECK inventory and isolated witnesses',async()=>{
  const ps=checks(await sql(table));expect(ps).toHaveLength(bads.length);
  for(const [i,p] of ps.entries()){
   const valid={candidate:rel(row)},bad={candidate:rel({...row,...bads[i]!})};
   expect(await evaluate(p,valid,true),table+' CHECK '+(i+1)+' valid').toBe(1);
   expect(await evaluate(p,bad,true),table+' CHECK '+(i+1)+' original').toBe(0);
   expect(await evaluate('1',bad,true),table+' CHECK '+(i+1)+' removed').toBe(1);
   expect(await evaluate('NOT ('+p+')',bad,true),table+' CHECK '+(i+1)+' inverted').toBe(1);
   expect(await evaluate(p,bad,true),table+' CHECK '+(i+1)+' restored').toBe(0);
  }
 },120000);
}
