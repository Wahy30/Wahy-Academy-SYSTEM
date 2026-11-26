-- Partial Task 12, manual/CSV only, UNREVIEWED.
-- Daily rows only; monthly manual entry unconfirmed, owner to confirm.
CREATE TABLE ad_spend_daily (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL CHECK (length(date)=10 AND date >= '0100-01-01' AND date(date,'+0 days') IS date),
  account TEXT NOT NULL CHECK (account IN ('usd','egp')),
  campaign_id TEXT NOT NULL DEFAULT '' CHECK (length(campaign_id)<=32 AND campaign_id NOT GLOB '*[^0-9]*'),
  adset_id TEXT NOT NULL DEFAULT '' CHECK (length(adset_id)<=32 AND adset_id NOT GLOB '*[^0-9]*'),
  ad_id TEXT NOT NULL DEFAULT '' CHECK (length(ad_id)<=32 AND ad_id NOT GLOB '*[^0-9]*'),
  spend INTEGER NOT NULL CHECK (typeof(spend)='integer' AND spend BETWEEN 0 AND 9007199254740991),
  spend_charged INTEGER CHECK (spend_charged IS NULL OR (typeof(spend_charged)='integer' AND spend_charged BETWEEN 0 AND 9007199254740991)),
  currency TEXT NOT NULL,
  -- Direction and same-rate-per-month policy unconfirmed, owner to confirm. Never used in calculations here.
  egp_per_usd TEXT CHECK (egp_per_usd IS NULL OR (typeof(egp_per_usd)='text' AND length(egp_per_usd) BETWEEN 1 AND 25
    AND egp_per_usd NOT GLOB '*[^0-9.]*' AND egp_per_usd GLOB '*[1-9]*'
    AND substr(egp_per_usd,1,1)<>'.' AND substr(egp_per_usd,-1)<>'.'
    AND length(egp_per_usd)-length(replace(egp_per_usd,'.',''))<=1
    AND (CASE WHEN instr(egp_per_usd,'.')=0 THEN length(egp_per_usd)<=12 ELSE instr(egp_per_usd,'.')<=13 AND length(egp_per_usd)-instr(egp_per_usd,'.')<=12 END))),
  impressions INTEGER NOT NULL CHECK (typeof(impressions)='integer' AND impressions BETWEEN 0 AND 9007199254740991),
  conversations INTEGER NOT NULL CHECK (typeof(conversations)='integer' AND conversations BETWEEN 0 AND 9007199254740991),
  leads INTEGER NOT NULL CHECK (typeof(leads)='integer' AND leads BETWEEN 0 AND 9007199254740991),
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
  -- Both manual account scopes unconfirmed, owner to confirm. Charged spend is entered, never calculated.
  CHECK ((account='usd' AND currency='USD' AND spend_charged IS NULL AND egp_per_usd IS NULL)
      OR (account='egp' AND currency='EGP' AND spend_charged IS NOT NULL)),
  CHECK (adset_id='' OR campaign_id<>''),
  CHECK (ad_id='' OR adset_id<>''),
  UNIQUE(date,account,campaign_id,adset_id,ad_id)
);
CREATE INDEX idx_ad_spend_daily_date_id ON ad_spend_daily(date,id);
-- Mixed aggregate/detail policy unconfirmed, owner to confirm. Reject ancestor overlap to avoid double counting.
CREATE TRIGGER ad_spend_daily_no_overlap BEFORE INSERT ON ad_spend_daily
WHEN NEW.deleted_at IS NULL AND EXISTS (
  SELECT 1 FROM ad_spend_daily s WHERE s.date=NEW.date AND s.account=NEW.account AND s.deleted_at IS NULL
    AND (s.campaign_id='' OR NEW.campaign_id='' OR s.campaign_id=NEW.campaign_id)
    AND (s.adset_id='' OR NEW.adset_id='' OR s.adset_id=NEW.adset_id)
    AND (s.ad_id='' OR NEW.ad_id='' OR s.ad_id=NEW.ad_id)
    AND (s.campaign_id<>NEW.campaign_id OR s.adset_id<>NEW.adset_id OR s.ad_id<>NEW.ad_id)
)
BEGIN SELECT RAISE(ABORT,'ad_spend_overlap'); END;
