// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Port only: no transport, endpoint, token, credential or live implementation.
export type MetaPullAccount='usd';
export interface MetaDailySpend { amount_minor:number; currency:'USD'|'EGP'; impressions:number; conversations:number; leads:number }
export interface MetaInsightsClient {
  /** Latest fully elapsed report date in the provider account calendar. */
  latestCompletedDay?(now: Date): Promise<string>;
  /** null is no observed day; an explicit amount of zero is a real observation. */
  fetchDailySpend(account:MetaPullAccount,date:string):Promise<MetaDailySpend|null>;
}
