-- KRR GLOBAL Non-Destructive Migration 006 (PostgreSQL 14+)
-- Commercial Developer API Marketplace, Scoped API Keys, Orders & Request Telemetry

CREATE TABLE IF NOT EXISTS developer_api_plans (
  id BIGSERIAL PRIMARY KEY,
  code VARCHAR(64) NOT NULL UNIQUE,
  name_en VARCHAR(160) NOT NULL,
  name_fr VARCHAR(160) NOT NULL DEFAULT '',
  description_en TEXT NOT NULL DEFAULT '',
  description_fr TEXT NOT NULL DEFAULT '',
  billing_period VARCHAR(20) NOT NULL DEFAULT 'MONTHLY',
  duration_days INTEGER NOT NULL DEFAULT 30,
  price NUMERIC(14,2) NOT NULL DEFAULT 0,
  currency VARCHAR(10) NOT NULL DEFAULT 'XAF',
  monthly_request_quota INTEGER NOT NULL DEFAULT 25000,
  rate_limit_per_minute INTEGER NOT NULL DEFAULT 60,
  max_api_keys INTEGER NOT NULL DEFAULT 2,
  allowed_scopes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  features_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS developer_accounts (
  id BIGSERIAL PRIMARY KEY,
  full_name VARCHAR(180) NOT NULL,
  company_name VARCHAR(180) NOT NULL DEFAULT '',
  email VARCHAR(180) NOT NULL UNIQUE,
  phone VARCHAR(64) NOT NULL DEFAULT '',
  password_hash VARCHAR(255) NOT NULL,
  website_url VARCHAR(255) NOT NULL DEFAULT '',
  intended_use_case TEXT DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS developer_sessions (
  token_hash VARCHAR(64) PRIMARY KEY,
  developer_id BIGINT NOT NULL REFERENCES developer_accounts(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  ip_address VARCHAR(64) DEFAULT '',
  user_agent VARCHAR(255) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS developer_api_orders (
  id BIGSERIAL PRIMARY KEY,
  order_number VARCHAR(64) NOT NULL UNIQUE,
  developer_id BIGINT NOT NULL REFERENCES developer_accounts(id) ON DELETE CASCADE,
  plan_id BIGINT NOT NULL REFERENCES developer_api_plans(id) ON DELETE RESTRICT,
  school_id BIGINT NULL,
  billing_period VARCHAR(24) NOT NULL DEFAULT 'MONTHLY',
  amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  currency VARCHAR(10) NOT NULL DEFAULT 'XAF',
  payment_method VARCHAR(24) NOT NULL DEFAULT 'MTN_MOMO',
  transaction_ref VARCHAR(120) NOT NULL DEFAULT '',
  sender_number VARCHAR(64) NOT NULL DEFAULT '',
  payment_date VARCHAR(40) NOT NULL DEFAULT '',
  proof_stored_filename VARCHAR(255) NOT NULL DEFAULT '',
  proof_original_filename VARCHAR(255) NOT NULL DEFAULT '',
  proof_mime_type VARCHAR(120) NOT NULL DEFAULT '',
  proof_size_bytes INTEGER NOT NULL DEFAULT 0,
  proof_sha256 VARCHAR(64) NOT NULL DEFAULT '',
  notes TEXT DEFAULT '',
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING_PAYMENT',
  reviewed_by BIGINT NULL,
  reviewed_at TIMESTAMPTZ NULL,
  review_note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS developer_api_subscriptions (
  id BIGSERIAL PRIMARY KEY,
  developer_id BIGINT NOT NULL REFERENCES developer_accounts(id) ON DELETE CASCADE,
  plan_id BIGINT NOT NULL REFERENCES developer_api_plans(id) ON DELETE RESTRICT,
  order_id BIGINT NULL REFERENCES developer_api_orders(id) ON DELETE SET NULL,
  school_id BIGINT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  monthly_request_quota INTEGER NOT NULL DEFAULT 25000,
  rate_limit_per_minute INTEGER NOT NULL DEFAULT 60,
  max_api_keys INTEGER NOT NULL DEFAULT 2,
  allowed_scopes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  requests_used_month INTEGER NOT NULL DEFAULT 0,
  quota_reset_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS developer_api_keys (
  id BIGSERIAL PRIMARY KEY,
  developer_id BIGINT NOT NULL REFERENCES developer_accounts(id) ON DELETE CASCADE,
  subscription_id BIGINT NOT NULL REFERENCES developer_api_subscriptions(id) ON DELETE CASCADE,
  school_id BIGINT NULL,
  key_name VARCHAR(160) NOT NULL,
  key_prefix VARCHAR(32) NOT NULL,
  key_hash VARCHAR(64) NOT NULL UNIQUE,
  scopes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  allowed_ips VARCHAR(255) NOT NULL DEFAULT '',
  webhook_url VARCHAR(255) NOT NULL DEFAULT '',
  webhook_secret_hash VARCHAR(64) NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  last_used_at TIMESTAMPTZ NULL,
  total_requests BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS developer_api_usage_logs (
  id BIGSERIAL PRIMARY KEY,
  api_key_id BIGINT NOT NULL REFERENCES developer_api_keys(id) ON DELETE CASCADE,
  developer_id BIGINT NOT NULL REFERENCES developer_accounts(id) ON DELETE CASCADE,
  endpoint VARCHAR(255) NOT NULL,
  method VARCHAR(12) NOT NULL,
  status_code INTEGER NOT NULL,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  ip_address VARCHAR(64) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dev_usage_dev ON developer_api_usage_logs(developer_id, created_at DESC);

INSERT INTO schema_migrations (version, description)
VALUES (
  '006_commercial_developer_api',
  'Commercial developer API plans, developer accounts, purchase orders, scoped API keys, and request usage telemetry'
)
ON CONFLICT (version) DO NOTHING;
