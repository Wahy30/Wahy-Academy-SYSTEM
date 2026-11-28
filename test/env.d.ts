import type { D1Migration } from 'cloudflare:test';
import type { Env as WorkerEnv } from '../src/worker/env';

declare global {
  namespace Cloudflare {
    interface Env extends WorkerEnv {
      TEST_MIGRATIONS: D1Migration[];
      TEST_STAGING_SEED: string;
      TEST_STAGING_REAL_SEED: string;
    }
  }
}
