// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { env } from 'cloudflare:test';
import { TxImpl } from '../../src/worker/tx';
import { def } from '../../src/modules/reports/module';
import { writeFunnelSummary } from '../../src/modules/reports/daily-stats';
export const statsTx = () => new TxImpl({ db: env.DB, module: def, actor: 'cron:daily' });
export async function warmFunnel(from: string, to: string) {
  const tx = statsTx(), changed = await writeFunnelSummary(env.DB, tx, from, to);
  await tx.commit();
  return changed;
}
