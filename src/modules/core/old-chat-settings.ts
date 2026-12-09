// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import type { RouteHandler } from '../../contracts/module';
import { ulid } from '../../shared/ulid';
import { boundedBody, commitStage, invalid } from '../imports/common';
import { assertOwner, configValid, deploymentReady, OLD_CHAT_MODEL, OLD_CHAT_SETTING, ownerId, providerReady, readOldChatConfig } from '../imports/old-chat-policy';
function view(c:Parameters<RouteHandler>[0],config:Awaited<ReturnType<typeof readOldChatConfig>>){return {...config,model:OLD_CHAT_MODEL,ready:providerReady(c.env,config),upload_enabled:c.env.APP_ENV==='local'||deploymentReady(c.env),available_providers:c.env.APP_ENV==='local'?['off','fake']:c.env.APP_ENV==='staging'?['off','workers_ai']:['off'],test_status:'real-service test pending deployment'};}
export const oldChatSettingsGet:RouteHandler=async c=>{ownerId(c.var.auth,'settings.manage');return c.json(view(c,await readOldChatConfig(c.env)));};
export const oldChatSettingsSet:RouteHandler=async c=>{
  const id=ownerId(c.var.auth,'settings.manage'),input=await boundedBody(c);
  // Only nonsecret allowlisted values. Reject credentials and arbitrary models/endpoints.
  if(!configValid(input)||input.provider==='fake'&&c.env.APP_ENV!=='local'||input.provider==='workers_ai'&&c.env.APP_ENV!=='staging')throw invalid('field_invalid_format');
  const before=await readOldChatConfig(c.env),at=new Date().toISOString(),tx=c.var.tx;
  assertOwner(tx,id);
  tx.run('INSERT INTO settings(id,key,value_json,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?4) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at,deleted_at=NULL',[ulid(),OLD_CHAT_SETTING,JSON.stringify(input),at,tx.actor],{entity:'settings',entityId:OLD_CHAT_SETTING,action:'update',before,after:input});
  await commitStage(tx);return c.json(view(c,input));
};
