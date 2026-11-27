// Shared next-open-period rule; extracted unchanged from Phase G.
import { cairoToday } from '../../shared/time';
import type { LedgerStageCtx } from './ledger-posting';
import { conflict } from './validation';
const nextMonth=(d:string)=>{const y=Number(d.slice(0,4)),m=Number(d.slice(5,7));return String(y+(m===12?1:0)).padStart(4,'0')+'-'+String(m===12?1:m+1).padStart(2,'0')+'-01';};
export async function deferralDay(ctx:LedgerStageCtx,day:string){
  const first=day.slice(0,7),today=cairoToday(ctx.now);
  const locks=(await ctx.db.prepare('SELECT period FROM ledger_effective_period_locks WHERE period>=?1 AND period<=?2 ORDER BY period LIMIT 121').bind(first,today.slice(0,7)).all<{period:string}>()).results;
  const closed=new Set(locks.map(x=>x.period));
  if(!closed.has(first))return conflict('original ad spend period is open');
  for(let d=nextMonth(day),n=1;d<=today&&n<=120;d=nextMonth(d),n++){
    if(!closed.has(d.slice(0,7))){
      ctx.tx.assert('SELECT 1 WHERE (SELECT COUNT(*) FROM ledger_effective_period_locks WHERE period>=?1 AND period<?2)=?3',[first,d.slice(0,7),n]);
      return d;
    }
  }
  return conflict('no eligible next open period within review limit');
}
