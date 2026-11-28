// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Credential-free status only; fixed tokens, no upstream payloads or IDs.
export type ConnectionStatus='not_configured'|'key_unavailable'|'deployment_pending'|'untested'|'testing'|'connected'|'failed';
export type PullStatus='not configured'|'awaiting connection'|'deployment pending'|'blocked: accounting cutover'|'ready'|'queued'|'running'|'observed'|'missing'|'failed';
export type MetaConnectionStatus={configured:boolean;connection_status:ConnectionStatus;pull_status:PullStatus};
