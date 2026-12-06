import { todayInCairo } from '../../../web/format';
import { addDays } from '../../../shared/time';
export function previousMonth(month:string){const [y,m]=month.split('-').map(Number);return m===1?(y-1)+'-12':y+'-'+String(m-1).padStart(2,'0');}
/** Shared reporting defaults: Cairo calendar dates, not browser-local or UTC midnight. End of range is exclusive. */
export const currentReportMonth=(now=new Date())=>todayInCairo(now).slice(0,7);
export const completedReportMonth=(now=new Date())=>previousMonth(currentReportMonth(now));
export function defaultRange(now=new Date()){const today=todayInCairo(now);return {from:addDays(today,-29),to:addDays(today,1)};}
