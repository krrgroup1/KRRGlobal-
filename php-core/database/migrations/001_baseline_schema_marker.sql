-- KRR GLOBAL Non-Destructive Migration 001 (Baseline Marker)
-- Apply ONLY after importing schema_mysql.sql (MySQL/MariaDB) or schema_postgres.sql (PostgreSQL).
-- This script never drops, truncates, or overwrites existing records.

-- MySQL 8 / MariaDB 10.6+ or PostgreSQL 15+ compatible migration ledger table creation
CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(80) PRIMARY KEY,
  description VARCHAR(255) NOT NULL,
  applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
