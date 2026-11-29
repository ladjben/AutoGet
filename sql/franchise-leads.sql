BEGIN;
CREATE TABLE IF NOT EXISTS marketing.franchise_leads (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid UNIQUE NOT NULL,
 fingerprint text NOT NULL, profile jsonb NOT NULL,
 status text NOT NULL DEFAULT 'new' CHECK(status IN ('new','to_call','contacted','meeting','qualified','on_hold','accepted','rejected')),
 next_call timestamptz, version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS franchise_leads_created ON marketing.franchise_leads(created_at DESC);
CREATE INDEX IF NOT EXISTS franchise_leads_callback ON marketing.franchise_leads(next_call) WHERE next_call IS NOT NULL;
CREATE TABLE IF NOT EXISTS marketing.franchise_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lead_id uuid NOT NULL REFERENCES marketing.franchise_leads(id),
 kind text NOT NULL, detail jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS franchise_events_lead ON marketing.franchise_events(lead_id,created_at);
CREATE TABLE IF NOT EXISTS marketing.franchise_rate_limits (bucket text PRIMARY KEY, attempts integer NOT NULL, resets_at timestamptz NOT NULL);
ALTER TABLE marketing.franchise_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing.franchise_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing.franchise_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON marketing.franchise_leads,marketing.franchise_events,marketing.franchise_rate_limits FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON marketing.franchise_leads,marketing.franchise_rate_limits TO autoget_marketing_app;
GRANT SELECT,INSERT ON marketing.franchise_events TO autoget_marketing_app;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='marketing' AND tablename='franchise_leads' AND policyname='marketing_server') THEN
 CREATE POLICY marketing_server ON marketing.franchise_leads FOR ALL TO autoget_marketing_app USING(true) WITH CHECK(true);
 CREATE POLICY marketing_server ON marketing.franchise_events FOR ALL TO autoget_marketing_app USING(true) WITH CHECK(true);
 CREATE POLICY marketing_server ON marketing.franchise_rate_limits FOR ALL TO autoget_marketing_app USING(true) WITH CHECK(true);
 END IF;
END $$;
COMMIT;
