-- Pilot 0104: local fictional aggregate analytics only. No individual references; spend remains in ad_spend_daily.
CREATE TABLE ad_analytics_dimensions(
 id TEXT PRIMARY KEY, analytics_fixture_key TEXT NOT NULL CHECK(analytics_fixture_key='demo_v1'),
 analytics_account TEXT NOT NULL CHECK(analytics_account IN ('usd','egp')),
 analytics_campaign_key TEXT NOT NULL CHECK(length(analytics_campaign_key) BETWEEN 1 AND 32 AND analytics_campaign_key NOT GLOB '*[^0-9]*'),
 analytics_adset_key TEXT NOT NULL CHECK(length(analytics_adset_key) BETWEEN 1 AND 32 AND analytics_adset_key NOT GLOB '*[^0-9]*'),
 analytics_ad_key TEXT NOT NULL CHECK(length(analytics_ad_key) BETWEEN 1 AND 32 AND analytics_ad_key NOT GLOB '*[^0-9]*'),
 analytics_platform_key TEXT NOT NULL CHECK(analytics_platform_key IN ('facebook','instagram','messenger')),
 analytics_objective_key TEXT NOT NULL CHECK(analytics_objective_key IN ('messages','leads')),
 analytics_business_key TEXT NOT NULL CHECK(analytics_business_key IN ('demo_inbox_a','demo_inbox_b')),
 analytics_currency TEXT NOT NULL CHECK((analytics_account='usd' AND analytics_currency='USD') OR (analytics_account='egp' AND analytics_currency='EGP')),
 created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
 UNIQUE(analytics_fixture_key,analytics_account,analytics_ad_key),
 UNIQUE(id,analytics_fixture_key,analytics_currency)
);
CREATE TABLE ad_analytics_fixture_monthly(
 id TEXT PRIMARY KEY, analytics_dimension_id TEXT NOT NULL, analytics_fixture_key TEXT NOT NULL CHECK(analytics_fixture_key='demo_v1'),
 analytics_month TEXT NOT NULL CHECK(analytics_month IN ('2026-01','2026-02','2026-03')),
 analytics_currency TEXT NOT NULL CHECK(analytics_currency IN ('USD','EGP')),
 analytics_academy_families INTEGER NOT NULL CHECK(typeof(analytics_academy_families)='integer' AND analytics_academy_families BETWEEN 0 AND 9007199254740991),
 analytics_qualified INTEGER NOT NULL CHECK(typeof(analytics_qualified)='integer' AND analytics_qualified BETWEEN 0 AND 9007199254740991),
 analytics_trial_booked INTEGER NOT NULL CHECK(typeof(analytics_trial_booked)='integer' AND analytics_trial_booked BETWEEN 0 AND 9007199254740991),
 analytics_trial_attended INTEGER NOT NULL CHECK(typeof(analytics_trial_attended)='integer' AND analytics_trial_attended BETWEEN 0 AND 9007199254740991),
 analytics_new_subscribers INTEGER NOT NULL CHECK(typeof(analytics_new_subscribers)='integer' AND analytics_new_subscribers BETWEEN 0 AND 9007199254740991),
 analytics_first_paid INTEGER NOT NULL CHECK(typeof(analytics_first_paid)='integer' AND analytics_first_paid BETWEEN 0 AND 9007199254740991),
 analytics_first_revenue_minor INTEGER NOT NULL CHECK(typeof(analytics_first_revenue_minor)='integer' AND analytics_first_revenue_minor BETWEEN 0 AND 9007199254740991),
 analytics_empty INTEGER NOT NULL CHECK(typeof(analytics_empty)='integer' AND analytics_empty BETWEEN 0 AND 9007199254740991),
 analytics_out_of_market INTEGER NOT NULL CHECK(typeof(analytics_out_of_market)='integer' AND analytics_out_of_market BETWEEN 0 AND 9007199254740991),
 analytics_price_objection INTEGER NOT NULL CHECK(typeof(analytics_price_objection)='integer' AND analytics_price_objection BETWEEN 0 AND 9007199254740991),
 created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
 FOREIGN KEY(analytics_dimension_id,analytics_fixture_key,analytics_currency) REFERENCES ad_analytics_dimensions(id,analytics_fixture_key,analytics_currency),
 UNIQUE(analytics_fixture_key,analytics_month,analytics_dimension_id),
 CHECK(analytics_academy_families>=analytics_qualified AND analytics_qualified>=analytics_trial_booked AND analytics_trial_booked>=analytics_trial_attended AND analytics_trial_attended>=analytics_new_subscribers AND analytics_new_subscribers>=analytics_first_paid),
 CHECK(analytics_first_paid>0 OR analytics_first_revenue_minor=0),
 CHECK(analytics_empty<=analytics_academy_families AND analytics_out_of_market<=analytics_academy_families-analytics_empty AND analytics_price_objection<=analytics_academy_families-analytics_empty-analytics_out_of_market)
);
CREATE INDEX idx_ad_analytics_month ON ad_analytics_fixture_monthly(analytics_fixture_key,analytics_month,analytics_currency);
CREATE INDEX idx_ad_analytics_dimension ON ad_analytics_fixture_monthly(analytics_dimension_id);
