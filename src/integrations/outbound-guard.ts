// Fail-closed outbound guard (pre-deploy gate, 2 Dec 2026; audit t18 high):
// staging must never reach real third parties (Meta, respond.io, Gmail, PayPal live, Google Drive)
// unless the deployment explicitly opts in with STAGING_OUTBOUND_ENABLED = 'yes'.
// Default is deny: an unset or mistyped variable keeps every outbound channel closed.
import type { Env } from '../worker/env';

export const stagingOutboundAllowed = (env: Pick<Env, 'APP_ENV' | 'STAGING_OUTBOUND_ENABLED'>): boolean =>
  env.APP_ENV !== 'staging' || env.STAGING_OUTBOUND_ENABLED === 'yes';
