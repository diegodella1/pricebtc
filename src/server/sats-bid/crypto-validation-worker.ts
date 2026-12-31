import type pg from "pg";
import type { BidConfig } from "./config.js";
import { randomUUID } from "node:crypto";
import { roundWindow } from "./domain.js";
import { transaction, type Sql } from "./db.js";
import {
  validateTronscanTx,
  validateSolanaTx,
  validateBitcoinTx,
  getAvailableAssets,
  type TxValidationResult,
} from "./crypto-sponsors.js";

export async function ensureCryptoParticipant(
  sql: Sql,
  config: BidConfig,
  sponsor: {
    id: string;
    session_id: string;
    name: string;
    description: string;
    url: string;
    normalized_domain: string;
    logo_asset_id: string | null;
  },
  clock: () => Date,
): Promise<string> {
  const now = clock();
  const window = roundWindow(now);

  const roundResult = await sql.query<{ id: string }>(
    `INSERT INTO rounds(id, date, starts_at, ends_at)
     VALUES($1, $2, $3, $4)
     ON CONFLICT(date) DO UPDATE SET date = excluded.date
     RETURNING id`,
    [randomUUID(), window.date, window.starts, window.ends],
  );
  const roundId = roundResult.rows[0]!.id;

  const blocked = await sql.query(
    "SELECT 1 FROM blocked_domains WHERE disabled_at IS NULL AND (normalized_domain=$1 OR (include_subdomains AND right($1,length(normalized_domain)+1)='.'||normalized_domain))",
    [sponsor.normalized_domain],
  );

  const computedStatus = blocked.rowCount
    ? "rejected"
    : config.MODERATION_MODE === "manual" ||
        /\b(casino|porn|guaranteed profit|double your bitcoin|seed phrase)\b/i.test(
          `${sponsor.name} ${sponsor.description}`,
        )
      ? "pending"
      : "approved";

  // Verify logo asset ownership before referencing it
  let safeLogoAssetId: string | null = null;
  if (sponsor.logo_asset_id) {
    const owned = await sql.query(
      "SELECT 1 FROM assets WHERE id=$1 AND session_id=$2",
      [sponsor.logo_asset_id, sponsor.session_id],
    );
    if (owned.rowCount) {
      safeLogoAssetId = sponsor.logo_asset_id;
    }
  }

  const existingParticipant = await sql.query<{ id: string; moderation_status: string; logo_asset_id: string | null }>(
    "SELECT id, moderation_status, logo_asset_id FROM participants WHERE session_id=$1 AND round_id=$2 FOR UPDATE",
    [sponsor.session_id, roundId],
  );

  let participantId: string;

  if (existingParticipant.rowCount && existingParticipant.rowCount > 0) {
    const existing = existingParticipant.rows[0]!;
    participantId = existing.id;
    // Never downgrade/override a prior admin rejection back to approved
    const nextStatus = existing.moderation_status === "rejected" ? "rejected" : computedStatus;
    const nextLogo = safeLogoAssetId ?? existing.logo_asset_id;

    await sql.query(
      `UPDATE participants
       SET name=$1, description=$2, url=$3, normalized_domain=$4,
           logo_asset_id=$5, moderation_status=$6, version=version+1, updated_at=$7
       WHERE id=$8`,
      [
        sponsor.name,
        sponsor.description,
        sponsor.url,
        sponsor.normalized_domain,
        nextLogo,
        nextStatus,
        now,
        participantId,
      ],
    );
  } else {
    participantId = randomUUID();

    await sql.query(
      `INSERT INTO participants(id, session_id, round_id, name, description, url, normalized_domain, logo_asset_id, moderation_status, rules_version, created_at, updated_at)
       VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)`,
      [
        participantId,
        sponsor.session_id,
        roundId,
        sponsor.name,
        sponsor.description,
        sponsor.url,
        sponsor.normalized_domain,
        safeLogoAssetId,
        computedStatus,
        config.RULES_VERSION,
        now,
      ],
    );
  }

  return participantId;
}

export async function runCryptoValidationWorker(
  pool: pg.Pool,
  config: BidConfig,
  getBtcPrice: () => Promise<number>,
  clock: () => Date = () => new Date(),
) {
  const assets = getAvailableAssets(config);
  if (assets.length === 0) {
    return;
  }

  // Coordinate across multiple processes via job_leases if available
  const leaseOwner = randomUUID();
  const now = clock();
  let acquiredLease = false;
  try {
    const lease = await pool.query(
      `INSERT INTO job_leases(name, owner, expires_at)
       VALUES('crypto-validate', $1, $2)
       ON CONFLICT(name) DO UPDATE
       SET owner=excluded.owner, expires_at=excluded.expires_at
       WHERE job_leases.expires_at < $3
       RETURNING name`,
      [leaseOwner, new Date(now.getTime() + 60_000), now],
    );
    if (!lease.rowCount) return;
    acquiredLease = true;
  } catch {
    // Allow running in minimal test DBs without job_leases table
  }

  try {
    const pending = await pool.query(
      `SELECT id, asset_type, deposit_address, tx_hash, required_confirmations, validation_status
       FROM crypto_sponsors
       WHERE validation_status IN ('pending', 'validating')
         AND tx_hash IS NOT NULL
       ORDER BY validated_at ASC NULLS FIRST, created_at ASC
       LIMIT 10`,
    );

    for (const row of pending.rows) {
      try {
        await pool.query(
          "UPDATE crypto_sponsors SET validation_status='validating' WHERE id=$1 AND validation_status IN ('pending', 'validating')",
          [row.id],
        );

        const asset = assets.find((a) => a.type === row.asset_type);
        if (!asset) {
          await pool.query(
            "UPDATE crypto_sponsors SET validation_status='failed', validation_error=$2, validated_at=$3 WHERE id=$1",
            [row.id, "Asset configuration not found", clock()],
          );
          continue;
        }

        let result: TxValidationResult;
        let btcRateUsed: number | null = null;

        if (row.asset_type === "USDT_TRC20") {
          result = await validateTronscanTx(config, row.deposit_address, row.tx_hash);
          if (result.valid) {
            result.amountUsd = Number(BigInt(result.amount)) / 1_000_000;
          }
        } else if (row.asset_type === "USDC_SOL") {
          result = await validateSolanaTx(config, row.deposit_address, row.tx_hash);
          if (result.valid) {
            result.amountUsd = Number(BigInt(result.amount)) / 1_000_000;
          }
        } else if (row.asset_type === "BTC") {
          btcRateUsed = await getBtcPrice();
          result = await validateBitcoinTx(config, row.deposit_address, row.tx_hash, btcRateUsed);
        } else {
          throw new Error(`Unknown asset type: ${row.asset_type}`);
        }

        // Transient explorer/RPC/price error: stay pending and retry next tick
        if (!result.valid && result.retryable) {
          await pool.query(
            "UPDATE crypto_sponsors SET validation_status='pending', validation_error=$2, validated_at=$3 WHERE id=$1",
            [row.id, result.error || "Temporary verification delay", clock()],
          );
          continue;
        }

        if (!result.valid) {
          await pool.query(
            "UPDATE crypto_sponsors SET validation_status='rejected', validation_error=$2, confirmations=$3, validated_at=$4 WHERE id=$1",
            [row.id, result.error || "Validation failed", result.confirmations, clock()],
          );
          continue;
        }

        if (result.confirmations < row.required_confirmations) {
          await pool.query(
            "UPDATE crypto_sponsors SET validation_status='pending', validation_error=NULL, confirmations=$2, validated_at=$3 WHERE id=$1",
            [row.id, result.confirmations, clock()],
          );
          continue;
        }

        const amountUsd = result.amountUsd || 0;
        if (amountUsd < asset.minUsd) {
          await pool.query(
            "UPDATE crypto_sponsors SET validation_status='rejected', validation_error=$2, confirmations=$3, amount_usd=$4, validated_at=$5 WHERE id=$1",
            [
              row.id,
              `Amount below minimum $${asset.minUsd.toFixed(2)} USD`,
              result.confirmations,
              amountUsd.toFixed(2),
              clock(),
            ],
          );
          continue;
        }

        await transaction(pool, async (sql) => {
          const locked = await sql.query(
            "SELECT * FROM crypto_sponsors WHERE id=$1 FOR UPDATE",
            [row.id],
          );
          const sponsorRow = locked.rows[0];
          if (!sponsorRow || sponsorRow.validation_status === "confirmed") {
            return;
          }

          const confirmedAt = clock();
          await sql.query(
            `UPDATE crypto_sponsors
             SET validation_status='confirmed',
                 validation_error=NULL,
                 confirmations=$2,
                 amount_units=$3,
                 amount_usd=$4,
                 btc_usd_rate=$5,
                 validated_at=$6,
                 confirmed_at=$6
             WHERE id=$1`,
            [
              row.id,
              result.confirmations,
              result.amount,
              amountUsd.toFixed(2),
              btcRateUsed ? btcRateUsed.toFixed(2) : null,
              confirmedAt,
            ],
          );

          const hasProfile = sponsorRow.name && sponsorRow.name.trim().length > 0;
          if (hasProfile && !sponsorRow.participant_id) {
            const participantId = await ensureCryptoParticipant(
              sql,
              config,
              sponsorRow,
              clock,
            );

            // Atomic guard prevents double-crediting even under concurrent PATCH/worker races
            const credited = await sql.query(
              "UPDATE crypto_sponsors SET participant_id=$2 WHERE id=$1 AND participant_id IS NULL RETURNING id",
              [row.id, participantId],
            );

            if (credited.rowCount === 1) {
              await sql.query(
                `INSERT INTO sponsor_usd_totals (participant_id, total_usd, payment_count, last_payment_at, updated_at)
                 VALUES ($1, $2, 1, $3, $3)
                 ON CONFLICT (participant_id) DO UPDATE
                 SET total_usd = sponsor_usd_totals.total_usd + EXCLUDED.total_usd,
                     payment_count = sponsor_usd_totals.payment_count + 1,
                     last_payment_at = EXCLUDED.last_payment_at,
                     updated_at = EXCLUDED.updated_at`,
                [participantId, amountUsd.toFixed(2), confirmedAt],
              );
            }
          }
        });
      } catch (error) {
        console.error(`Validation error for crypto payment ${row.id}:`, error);
        // Transient network/timeout errors return to pending so they retry next cycle
        await pool.query(
          "UPDATE crypto_sponsors SET validation_status='pending', validation_error=$2, validated_at=$3 WHERE id=$1",
          [row.id, (error as Error).message, clock()],
        );
      }
    }
  } finally {
    if (acquiredLease) {
      await pool
        .query("UPDATE job_leases SET expires_at=$2 WHERE name='crypto-validate' AND owner=$1", [
          leaseOwner,
          new Date(0),
        ])
        .catch(() => undefined);
    }
  }
}

export function startCryptoValidationWorker(
  pool: pg.Pool,
  config: BidConfig,
  getBtcPrice: () => Promise<number>,
  intervalMs = 30000,
) {
  let running = false;

  const run = async () => {
    if (running) return;
    running = true;
    try {
      await runCryptoValidationWorker(pool, config, getBtcPrice);
    } catch (error) {
      console.error("Crypto validation worker error:", error);
    } finally {
      running = false;
    }
  };

  void run();
  const interval = setInterval(run, intervalMs);
  interval.unref?.();

  return () => clearInterval(interval);
}
