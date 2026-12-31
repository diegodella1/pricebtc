-- Crypto sponsors tables, Stripe subscription status completeness, and performance/maintenance indexes

CREATE TABLE IF NOT EXISTS crypto_sponsors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES participant_sessions ON DELETE CASCADE,
  participant_id uuid REFERENCES participants ON DELETE SET NULL,
  name text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  url text NOT NULL DEFAULT '',
  normalized_domain text NOT NULL DEFAULT '',
  logo_asset_id uuid REFERENCES assets ON DELETE SET NULL,
  asset_type text NOT NULL CHECK (asset_type IN ('USDT_TRC20', 'USDC_SOL', 'BTC')),
  deposit_address text NOT NULL,
  tx_hash text,
  amount_units text NOT NULL DEFAULT '0',
  amount_usd numeric(14, 2) NOT NULL DEFAULT 0,
  btc_usd_rate numeric(14, 2),
  validation_status text NOT NULL DEFAULT 'watching'
    CHECK (validation_status IN ('watching', 'pending', 'validating', 'confirmed', 'rejected', 'failed')),
  confirmations integer NOT NULL DEFAULT 0,
  required_confirmations integer NOT NULL DEFAULT 1,
  explorer_data jsonb,
  validation_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  validated_at timestamptz,
  confirmed_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS crypto_sponsors_unique_tx_idx
  ON crypto_sponsors (asset_type, deposit_address, tx_hash)
  WHERE tx_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS crypto_sponsors_status_idx
  ON crypto_sponsors (validation_status, created_at);

CREATE INDEX IF NOT EXISTS crypto_sponsors_watching_idx
  ON crypto_sponsors (asset_type, deposit_address, created_at)
  WHERE validation_status = 'watching' AND tx_hash IS NULL;

CREATE TABLE IF NOT EXISTS sponsor_usd_totals (
  participant_id uuid PRIMARY KEY REFERENCES participants ON DELETE CASCADE,
  total_usd numeric(14, 2) NOT NULL DEFAULT 0 CHECK (total_usd >= 0),
  payment_count integer NOT NULL DEFAULT 0 CHECK (payment_count >= 0),
  last_payment_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sponsor_usd_totals_rank_idx
  ON sponsor_usd_totals (total_usd DESC, last_payment_at ASC);

CREATE TABLE IF NOT EXISTS deposit_watcher_cursors (
  asset_type text PRIMARY KEY CHECK (asset_type IN ('USDT_TRC20', 'USDC_SOL', 'BTC')),
  last_tx_hash text,
  last_poll_at timestamptz NOT NULL DEFAULT now(),
  consecutive_errors integer NOT NULL DEFAULT 0
);

-- Allow all valid Stripe subscription statuses including incomplete_expired and unpaid
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'subscriptions'
  ) THEN
    ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_status_check;
    ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_status_check
      CHECK (status IN ('active', 'canceled', 'past_due', 'incomplete', 'incomplete_expired', 'trialing', 'paused', 'unpaid'));
  END IF;
END $$;

-- Missing hot-path & maintenance indexes
CREATE INDEX IF NOT EXISTS participant_totals_rank_idx
  ON participant_totals (round_id, total_sats DESC, total_reached_sequence, participant_id);

CREATE INDEX IF NOT EXISTS domain_events_participant_round_type_idx
  ON domain_events (participant_id, round_id, type);

CREATE INDEX IF NOT EXISTS participants_normalized_domain_idx
  ON participants (normalized_domain);

CREATE INDEX IF NOT EXISTS payments_created_at_idx
  ON payments (created_at);

CREATE INDEX IF NOT EXISTS rate_limits_expires_at_idx
  ON rate_limits (expires_at);

CREATE INDEX IF NOT EXISTS client_events_occurred_at_idx
  ON client_events (occurred_at);

CREATE INDEX IF NOT EXISTS participant_sessions_expires_at_idx
  ON participant_sessions (expires_at);

CREATE INDEX IF NOT EXISTS admin_sessions_expires_at_idx
  ON admin_sessions (expires_at);
