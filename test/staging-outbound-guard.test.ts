// Fail-closed staging outbound guard (pre-deploy gate, audit t18 high):
// staging never reaches real Meta / respond.io / Gmail / PayPal live / Google Drive
// unless STAGING_OUTBOUND_ENABLED='yes' is set deliberately on the deployment.
import { describe, expect, it } from 'vitest';
import { stagingOutboundAllowed } from '../src/integrations/outbound-guard';
import { metaLivePullReady, metaLiveReadReady } from '../src/integrations/meta-graph';
import { driveConfig } from '../src/integrations/google-drive';
import type { Env } from '../src/worker/env';

const asEnv = (o: Partial<Env>): Env => o as Env;

describe('staging outbound guard is fail-closed', () => {
  it('allows local and production, denies staging by default', () => {
    // local reaches nothing real unless a test injects its fake fetch
    expect(stagingOutboundAllowed(asEnv({ APP_ENV: 'local' }))).toBe(false);
    expect(stagingOutboundAllowed(asEnv({ APP_ENV: 'local' }), true)).toBe(true);
    expect(stagingOutboundAllowed(asEnv({ APP_ENV: 'production' }))).toBe(true);
    expect(stagingOutboundAllowed(asEnv({ APP_ENV: 'staging' }))).toBe(false);
    // a mistyped or empty opt-in still denies (fail closed)
    expect(stagingOutboundAllowed(asEnv({ APP_ENV: 'staging', STAGING_OUTBOUND_ENABLED: 'true' }))).toBe(false);
    expect(stagingOutboundAllowed(asEnv({ APP_ENV: 'staging', STAGING_OUTBOUND_ENABLED: '' }))).toBe(false);
  });

  it('allows staging only with the explicit yes opt-in', () => {
    expect(stagingOutboundAllowed(asEnv({ APP_ENV: 'staging', STAGING_OUTBOUND_ENABLED: 'yes' }))).toBe(true);
  });

  it('meta live read/pull stay off on staging even when META_LIVE_* flags are set', () => {
    const base = { APP_ENV: 'staging', META_LIVE_READ_ENABLED: 'true', META_LIVE_PULL_ENABLED: 'true', META_GRAPH_VERSION: 'v21.0', META_CONVERSATION_ACTION: 'cta', META_LEAD_ACTION: 'lead', META_ACTION_ATTRIBUTION_WINDOWS: '7d_click,1d_view', META_ACTION_REPORT_TIME: 'impression' } as Partial<Env>;
    expect(metaLiveReadReady(asEnv(base))).toBe(false);
    expect(metaLivePullReady(asEnv(base))).toBe(false);
    expect(metaLiveReadReady(asEnv({ ...base, STAGING_OUTBOUND_ENABLED: 'yes' }))).toBe(true);
  });

  it('driveConfig returns null on staging even with full GDRIVE_* secrets present', () => {
    const full = { GDRIVE_CLIENT_ID: 'cid', GDRIVE_CLIENT_SECRET: 'cs', GDRIVE_REFRESH_TOKEN: 'rt', GDRIVE_FOLDER_ID: 'AbCdEfGhIj1234' } as Partial<Env>;
    expect(driveConfig(asEnv({ ...full, APP_ENV: 'production' }))).not.toBeNull();
    expect(driveConfig(asEnv({ ...full, APP_ENV: 'staging' }))).toBeNull();
    expect(driveConfig(asEnv({ ...full, APP_ENV: 'staging', STAGING_OUTBOUND_ENABLED: 'yes' }))).not.toBeNull();
  });
});
