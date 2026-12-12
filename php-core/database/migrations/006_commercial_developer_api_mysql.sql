-- KRR GLOBAL Non-Destructive Migration 006 (MySQL 8.0+ / MariaDB 10.6+)
-- Commercial Developer API Marketplace, Scoped API Keys, Orders & Request Telemetry

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE IF NOT EXISTS developer_api_plans (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(64) NOT NULL UNIQUE,
  name_en VARCHAR(160) NOT NULL,
  name_fr VARCHAR(160) NOT NULL DEFAULT '',
  description_en TEXT NOT NULL,
  description_fr TEXT NOT NULL,
  billing_period ENUM('MONTHLY', 'ANNUAL', 'LIFETIME') NOT NULL DEFAULT 'MONTHLY',
  duration_days INT NOT NULL DEFAULT 30,
  price DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  currency VARCHAR(10) NOT NULL DEFAULT 'XAF',
  monthly_request_quota INT NOT NULL DEFAULT 25000,
  rate_limit_per_minute INT NOT NULL DEFAULT 60,
  max_api_keys INT NOT NULL DEFAULT 2,
  allowed_scopes_json JSON NOT NULL,
  features_json JSON NOT NULL,
  is_featured TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS developer_accounts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(180) NOT NULL,
  company_name VARCHAR(180) NOT NULL DEFAULT '',
  email VARCHAR(180) NOT NULL UNIQUE,
  phone VARCHAR(64) NOT NULL DEFAULT '',
  password_hash VARCHAR(255) NOT NULL,
  website_url VARCHAR(255) NOT NULL DEFAULT '',
  intended_use_case TEXT,
  status ENUM('ACTIVE', 'SUSPENDED') NOT NULL DEFAULT 'ACTIVE',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS developer_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  developer_id BIGINT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  ip_address VARCHAR(64) DEFAULT '',
  user_agent VARCHAR(255) DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_dev_sess_acc FOREIGN KEY (developer_id) REFERENCES developer_accounts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS developer_api_orders (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_number VARCHAR(64) NOT NULL UNIQUE,
  developer_id BIGINT UNSIGNED NOT NULL,
  plan_id BIGINT UNSIGNED NOT NULL,
  school_id BIGINT UNSIGNED NULL,
  billing_period VARCHAR(24) NOT NULL DEFAULT 'MONTHLY',
  amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  currency VARCHAR(10) NOT NULL DEFAULT 'XAF',
  payment_method ENUM('MTN_MOMO', 'ORANGE_MONEY', 'ADMIN_GRANT') NOT NULL DEFAULT 'MTN_MOMO',
  transaction_ref VARCHAR(120) NOT NULL DEFAULT '',
  sender_number VARCHAR(64) NOT NULL DEFAULT '',
  payment_date VARCHAR(40) NOT NULL DEFAULT '',
  proof_stored_filename VARCHAR(255) NOT NULL DEFAULT '',
  proof_original_filename VARCHAR(255) NOT NULL DEFAULT '',
  proof_mime_type VARCHAR(120) NOT NULL DEFAULT '',
  proof_size_bytes INT UNSIGNED NOT NULL DEFAULT 0,
  proof_sha256 CHAR(64) NOT NULL DEFAULT '',
  notes TEXT,
  status ENUM('PENDING_PAYMENT', 'PAYMENT_UNDER_REVIEW', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING_PAYMENT',
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  review_note TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_dev_ord_acc FOREIGN KEY (developer_id) REFERENCES developer_accounts(id) ON DELETE CASCADE,
  CONSTRAINT fk_dev_ord_plan FOREIGN KEY (plan_id) REFERENCES developer_api_plans(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS developer_api_subscriptions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  developer_id BIGINT UNSIGNED NOT NULL,
  plan_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NULL,
  school_id BIGINT UNSIGNED NULL,
  status ENUM('ACTIVE', 'EXPIRED', 'SUSPENDED') NOT NULL DEFAULT 'ACTIVE',
  starts_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  monthly_request_quota INT NOT NULL DEFAULT 25000,
  rate_limit_per_minute INT NOT NULL DEFAULT 60,
  max_api_keys INT NOT NULL DEFAULT 2,
  allowed_scopes_json JSON NOT NULL,
  requests_used_month INT NOT NULL DEFAULT 0,
  quota_reset_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_dev_sub_acc FOREIGN KEY (developer_id) REFERENCES developer_accounts(id) ON DELETE CASCADE,
  CONSTRAINT fk_dev_sub_plan FOREIGN KEY (plan_id) REFERENCES developer_api_plans(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS developer_api_keys (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  developer_id BIGINT UNSIGNED NOT NULL,
  subscription_id BIGINT UNSIGNED NOT NULL,
  school_id BIGINT UNSIGNED NULL,
  key_name VARCHAR(160) NOT NULL,
  key_prefix VARCHAR(32) NOT NULL,
  key_hash CHAR(64) NOT NULL UNIQUE,
  scopes_json JSON NOT NULL,
  allowed_ips VARCHAR(255) NOT NULL DEFAULT '',
  webhook_url VARCHAR(255) NOT NULL DEFAULT '',
  webhook_secret_hash CHAR(64) NOT NULL DEFAULT '',
  status ENUM('ACTIVE', 'REVOKED', 'EXPIRED') NOT NULL DEFAULT 'ACTIVE',
  last_used_at DATETIME NULL,
  total_requests BIGINT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at DATETIME NULL,
  CONSTRAINT fk_dev_key_acc FOREIGN KEY (developer_id) REFERENCES developer_accounts(id) ON DELETE CASCADE,
  CONSTRAINT fk_dev_key_sub FOREIGN KEY (subscription_id) REFERENCES developer_api_subscriptions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS developer_api_usage_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  api_key_id BIGINT UNSIGNED NOT NULL,
  developer_id BIGINT UNSIGNED NOT NULL,
  endpoint VARCHAR(255) NOT NULL,
  method VARCHAR(12) NOT NULL,
  status_code SMALLINT UNSIGNED NOT NULL,
  latency_ms INT UNSIGNED NOT NULL DEFAULT 0,
  ip_address VARCHAR(64) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_dev_usage_dev (developer_id, created_at),
  CONSTRAINT fk_dev_log_key FOREIGN KEY (api_key_id) REFERENCES developer_api_keys(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO schema_migrations (version, description)
VALUES (
  '006_commercial_developer_api',
  'Commercial developer API plans, developer accounts, purchase orders, scoped API keys, and request usage telemetry'
);
