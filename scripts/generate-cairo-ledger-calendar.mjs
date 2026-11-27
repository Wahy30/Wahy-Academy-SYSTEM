// Generate the immutable calendar SQL fragment for migration 0049. Run: node scripts/generate-cairo-ledger-calendar.mjs
// IANA/Intl data from the running Node runtime; UTC days sampled, transitions bisected to the second.
// Cairo's IANA history in this range has at most one transition per UTC day.
// Review runtime tzdata changes; never overwrite a deployed migration. Extend coverage in a new migration.
function generateCalendar(){
  const start=Date.parse('1970-01-01T00:00:00.000Z')/1000,end=Date.parse('2051-01-01T00:00:00.000Z')/1000,day=86400;
  const fmt=new Intl.DateTimeFormat('en-US',{timeZone:'Africa/Cairo',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const offset=s=>{const p=fmt.formatToParts(new Date(s*1000)),v=k=>Number(p.find(x=>x.type===k).value);return (Date.UTC(v('year'),v('month')-1,v('day'),v('hour')%24,v('minute'),v('second'))/1000-s)/60;};
  const iso=s=>new Date(s*1000).toISOString(),rows=[];let from=start,prev=start,old=offset(start);
  for(let sample=start+day;sample<=end;sample=Math.min(sample+day,end)){
    const current=offset(sample);
    if(current!==old){let lo=prev,hi=sample;while(hi-lo>1){const mid=Math.floor((lo+hi)/2);if(offset(mid)===old)lo=mid;else hi=mid;}
      if(!Number.isInteger(old)||offset(hi-1)!==old||offset(hi)!==current)throw Error('unexpected Cairo transition');
      if(hi<end){rows.push([iso(from),iso(hi),old]);from=hi;old=current;}
    }
    if(sample===end)break;prev=sample;
  }
  if(!Number.isInteger(old))throw Error('non-minute offset');
  rows.push([iso(from),iso(end),old]);return rows;
}
const calendarSql=rows=>`CREATE VIEW ledger_cairo_utc_offsets_v1 AS
SELECT json_extract(value,'$[0]') AS start_utc,json_extract(value,'$[1]') AS end_utc,json_extract(value,'$[2]') AS offset_minutes
FROM json_each('[
${rows.map(r=>JSON.stringify(r)).join(',\n')}
]');
`
process.stdout.write(calendarSql(generateCalendar()));
