// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional data only. A malformed stage_history.at must not break the daily funnel backfill scheduling.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { scheduleFunnelBackfill, DAILY_STATS_JOB } from '../src/modules/reports/daily-stats';
import { createCard, n, resetFamilies } from './support/families-harness';
import { statsTx } from './support/daily-stats-harness';
beforeEach(resetFamilies);
const jobs = () => n(`SELECT COUNT(*) AS n FROM jobs WHERE type='${DAILY_STATS_JOB}'`);
describe('daily_stats backfill scheduling: malformed stage_history.at', () => {
  it('an empty or unparsable oldest "at" falls back to the floor and still enqueues one sweep', async () => {
    await createCard('+12125550901');
    await env.DB.prepare(`INSERT INTO stage_history(id,family_id,from_stage_key,to_stage_key,at,actor,prev_id,note,created_at,updated_at) VALUES ('01HZZZZZZZZZZZZZZZZZZZZZZZ',(SELECT id FROM families LIMIT 1),'new_conversation','qualified','','handler:test',NULL,NULL,'2027-05-01T00:00:00.000Z','2027-05-01T00:00:00.000Z')`).run();
    const before = await jobs(), tx = statsTx();
    await scheduleFunnelBackfill({ env, tx, today: '2027-05-02' } as never);
    await tx.commit();
    expect(await jobs()).toBe(before + 1);
    const tx2 = statsTx();
    await scheduleFunnelBackfill({ env, tx: tx2, today: '2027-05-02' } as never);
    await tx2.commit();
    expect(await jobs()).toBe(before + 1);
  });
});
