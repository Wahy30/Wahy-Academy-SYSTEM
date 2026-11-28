// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Node 22.18+ (native TypeScript stripping). stdout only; never sends a request.
import { fakeChat, FAKE_CHAT_COUNT, OLD_CHAT_BATCH_LIMIT } from '../src/modules/imports/old-chat-fixtures.ts';
const count=process.argv[2]===undefined?FAKE_CHAT_COUNT:Number(process.argv[2]);
if(!Number.isSafeInteger(count)||count<1||count>FAKE_CHAT_COUNT)throw new Error('invalid synthetic count');
for(let start=0;start<count;start+=OLD_CHAT_BATCH_LIMIT){
  const size=Math.min(OLD_CHAT_BATCH_LIMIT,count-start);
  console.log(JSON.stringify({label:'local fake-data measurement, not staging',request:{start,count:size,assignee_id:'u_sales'},synthetic_rows:Array.from({length:size},(_,i)=>fakeChat(start+i))}));
}
