import { defineConfig } from 'vitest/config';
import { randomBytes } from 'node:crypto';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';

export default defineConfig({
  plugins: [cloudflareTest(async () => ({
    wrangler: { configPath: './wrangler.toml' },
    miniflare: { bindings: { TEST_MIGRATIONS: await readD1Migrations('./migrations'), TOTP_ENC_KEY: randomBytes(32).toString('base64url') } },
  }))],
  test: { include: ['test/simulation/**/*.sim.ts'], setupFiles: ['./test/apply-migrations.ts'], testTimeout: 180_000, hookTimeout: 180_000 },
});
