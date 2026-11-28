import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { runOutbox } from '../src/worker/outbox';
import { MAX_EVENT_ATTEMPTS } from '../src/contracts/events';
import { ulid } from '../src/shared/ulid';
import { cairoToday } from '../src/shared/time';
import { count, resetTables, testRuntime } from './support/harness';

beforeEach(resetTables);
it('counts malformed JSON as a failure without stopping the next event', async () => {
  const rt = testRuntime(), bad = ulid(), good = ulid(), now = new Date();
  const insert = "INSERT INTO events (id,name,payload_json,emitted_by,at,updated_at) VALUES (?1,'family.created',?2,'user:u_admin',?3,?3)";
  await env.DB.batch([env.DB.prepare(insert).bind(bad,'{',new Date(now.getTime()-1000).toISOString()),env.DB.prepare(insert).bind(good,JSON.stringify({familyId:ulid()}),now.toISOString())]);
  await expect(runOutbox(env,rt,now)).resolves.toMatchObject({done:1,retry:1,failed:0});
  const status = (id: string) => env.DB.prepare('SELECT status,attempts,locked_until FROM events WHERE id=?1').bind(id).first();
  expect(await status(bad)).toMatchObject({status:'failed',attempts:1,locked_until:null});
  expect(await status(good)).toMatchObject({status:'done',attempts:0,locked_until:null});
  expect(await count('SELECT COUNT(*) AS n FROM demo_effects WHERE event_id=?1',good)).toBe(1);
  expect(await count('SELECT COUNT(*) AS n FROM demo_effects WHERE event_id=?1',bad)).toBe(0);
  for(const minutes of [5,15,35,75]) await runOutbox(env,rt,new Date(now.getTime()+minutes*60_000));
  expect(await status(bad)).toMatchObject({status:'failed',attempts:MAX_EVENT_ATTEMPTS,locked_until:null});
  expect(await count('SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key=?1',`event_failed:invalid_payload:${cairoToday(new Date(now.getTime()+75*60_000))}`)).toBe(1);
});
