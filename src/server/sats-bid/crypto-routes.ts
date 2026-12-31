import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type pg from "pg";
import { BidError, validateProfile } from "./domain.js";
import type { BidConfig } from "./config.js";
import { transaction } from "./db.js";
import {
  createCryptoPayment,
  getCryptoPayment,
  getClaimableAssets,
  type AssetType,
} from "./crypto-sponsors.js";
import { ensureCryptoParticipant } from "./crypto-validation-worker.js";

const uuid = z.string().uuid();

export async function registerCryptoRoutes(
  app: FastifyInstance,
  pool: pg.Pool,
  config: BidConfig,
  getSession: (request: FastifyRequest, reply: FastifyReply, create?: boolean) => Promise<string>,
  quota: (key: string, max: number, seconds: number, reply: FastifyReply) => Promise<void>,
  csrf: (request: FastifyRequest) => void,
  clock: () => Date = () => new Date(),
  getBtcPrice?: () => Promise<number>,
  publicQuota?: (ip: string, reply: FastifyReply) => void,
) {
  const prefix = "/api/sats-bid/crypto-sponsors";

  app.get(`${prefix}/config`, async (request, reply) => {
    publicQuota?.(request.ip, reply);
    const assets = getClaimableAssets(config);
    const btcPriceUsd = getBtcPrice ? await getBtcPrice() : 0;
    return {
      enabled: assets.length > 0,
      btcPriceUsd: btcPriceUsd.toFixed(2),
      assets: assets.map((a) => ({
        type: a.type,
        address: a.address,
        label: a.label,
        network: a.network,
        minUsd: a.minUsd,
        confirmations: a.confirmations,
        warningMessage: a.warningMessage,
        confirmationWaitMessage: a.confirmationWaitMessage,
      })),
    };
  });

  app.post(`${prefix}/payments`, async (request, reply) => {
    csrf(request);
    await quota(`crypto-payment-ip:${request.ip}`, 20, 3600, reply);
    const sessionId = await getSession(request, reply, true);
    await quota(`crypto-payment:${sessionId}`, 5, 600, reply);

    const input = z
      .object({
        name: z.string().optional(),
        description: z.string().optional(),
        url: z.string().optional(),
        logo_asset_id: uuid.nullable().optional(),
        asset_type: z.enum(["USDT_TRC20", "USDC_SOL", "BTC"]),
        tx_hash: z.string().optional(),
      })
      .parse(request.body);

    let profile = { name: "", description: "", url: "", normalized_domain: "" };

    if (input.name && input.description && input.url) {
      profile = validateProfile({
        name: input.name,
        description: input.description,
        url: input.url,
      });
    }

    const payment = await createCryptoPayment(pool, config, sessionId, {
      ...profile,
      logo_asset_id: input.logo_asset_id || null,
      asset_type: input.asset_type as AssetType,
      tx_hash: input.tx_hash || null,
    }, clock);

    reply.code(202);
    return {
      id: payment.id,
      validation_status: payment.validation_status,
    };
  });

  app.get(`${prefix}/payments/:id`, async (request, reply) => {
    const id = uuid.parse((request.params as { id: string }).id);

    if (!request.cookies?.pricebtc_participant) {
      publicQuota?.(request.ip, reply);
      throw new BidError("NOT_FOUND", "Payment not found.", 404);
    }

    let sessionId: string;
    try {
      sessionId = await getSession(request, reply);
      await quota(`private:${sessionId}`, 60, 60, reply);
    } catch {
      publicQuota?.(request.ip, reply);
      throw new BidError("NOT_FOUND", "Payment not found.", 404);
    }

    const payment = await getCryptoPayment(pool, id);
    if (!payment || payment.session_id !== sessionId) {
      throw new BidError("NOT_FOUND", "Payment not found.", 404);
    }

    return {
      id: payment.id,
      asset_type: payment.asset_type,
      tx_hash: payment.tx_hash,
      amount_usd: payment.amount_usd,
      validation_status: payment.validation_status,
      confirmations: payment.confirmations,
      required_confirmations: payment.required_confirmations,
      validation_error: payment.validation_error,
      created_at: payment.created_at.toISOString(),
      validated_at: payment.validated_at?.toISOString() || null,
      confirmed_at: payment.confirmed_at?.toISOString() || null,
      server_time: clock().toISOString(),
      name: payment.name,
      description: payment.description,
      url: payment.url,
      logo_asset_id: payment.logo_asset_id,
    };
  });

  app.patch(`${prefix}/payments/:id/profile`, async (request, reply) => {
    csrf(request);
    const id = uuid.parse((request.params as { id: string }).id);
    const sessionId = await getSession(request, reply);
    await quota(`crypto-profile:${sessionId}`, 10, 600, reply);

    const input = z
      .object({
        name: z.string(),
        description: z.string(),
        url: z.string(),
        logo_asset_id: uuid.nullable().optional(),
      })
      .parse(request.body);

    const profile = validateProfile({
      name: input.name,
      description: input.description,
      url: input.url,
    });

    await transaction(pool, async (sql) => {
      const locked = await sql.query(
        "SELECT * FROM crypto_sponsors WHERE id=$1 FOR UPDATE",
        [id],
      );
      const payment = locked.rows[0];
      if (!payment || payment.session_id !== sessionId) {
        throw new BidError("NOT_FOUND", "Payment not found.", 404);
      }

      const nextLogoAssetId =
        input.logo_asset_id === undefined ? payment.logo_asset_id : input.logo_asset_id;

      if (nextLogoAssetId) {
        const ownedAsset = await sql.query(
          "SELECT 1 FROM assets WHERE id=$1 AND session_id=$2",
          [nextLogoAssetId, sessionId],
        );
        if (!ownedAsset.rowCount) {
          throw new BidError("INVALID_ASSET", "Logo does not belong to this session.", 422);
        }
      }

      await sql.query(
        `UPDATE crypto_sponsors
         SET name = $1, description = $2, url = $3, normalized_domain = $4, logo_asset_id = $5
         WHERE id = $6`,
        [profile.name, profile.description, profile.url, profile.normalized_domain, nextLogoAssetId, id],
      );

      if (payment.validation_status === "confirmed" && profile.name.trim().length > 0) {
        const participantId = await ensureCryptoParticipant(
          sql,
          config,
          {
            id: payment.id,
            session_id: payment.session_id,
            name: profile.name,
            description: profile.description,
            url: profile.url,
            normalized_domain: profile.normalized_domain,
            logo_asset_id: nextLogoAssetId,
          },
          clock,
        );

        // Atomic guard: only credit sponsor_usd_totals once when transitioning participant_id NULL -> set
        const credited = await sql.query(
          "UPDATE crypto_sponsors SET participant_id=$2 WHERE id=$1 AND participant_id IS NULL RETURNING id",
          [id, participantId],
        );

        if (credited.rowCount === 1) {
          const amountUsd = parseFloat(payment.amount_usd);
          await sql.query(
            `INSERT INTO sponsor_usd_totals (participant_id, total_usd, payment_count, last_payment_at, updated_at)
             VALUES ($1, $2, 1, $3, $3)
             ON CONFLICT (participant_id) DO UPDATE
             SET total_usd = sponsor_usd_totals.total_usd + EXCLUDED.total_usd,
                 payment_count = sponsor_usd_totals.payment_count + 1,
                 last_payment_at = EXCLUDED.last_payment_at,
                 updated_at = EXCLUDED.updated_at`,
            [participantId, amountUsd.toFixed(2), clock()],
          );
        }
      }
    });

    return { success: true };
  });

  app.get(`${prefix}/leaderboard`, async (request, reply) => {
    publicQuota?.(request.ip, reply);
    const limit = Math.min(
      Math.max(1, Number((request.query as { limit?: string })?.limit) || 21),
      100,
    );

    const result = await pool.query(
      `SELECT
        p.id, p.name, p.description, p.url, p.normalized_domain,
        p.logo_asset_id, t.total_usd, t.payment_count
      FROM sponsor_usd_totals t
      JOIN participants p ON p.id = t.participant_id
      WHERE p.moderation_status = 'approved' AND NOT p.hidden AND t.total_usd > 0
      ORDER BY t.total_usd DESC, t.last_payment_at ASC
      LIMIT $1`,
      [limit],
    );

    const participants = result.rows.map((row, index) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      url: row.url,
      normalized_domain: row.normalized_domain,
      logo_asset_id: row.logo_asset_id,
      total_usd: Number(row.total_usd).toFixed(2),
      payment_count: row.payment_count,
      position: index + 1,
    }));

    const summaryResult = await pool.query(
      `SELECT
         COALESCE(SUM(t.total_usd), 0) AS total,
         COUNT(*)::int AS participant_count
       FROM sponsor_usd_totals t
       JOIN participants p ON p.id = t.participant_id
       WHERE p.moderation_status = 'approved' AND NOT p.hidden AND t.total_usd > 0`,
    );

    reply.header("Cache-Control", "public, max-age=5");

    return {
      participants,
      leader: participants[0] || null,
      total_usd: Number(summaryResult.rows[0]?.total ?? 0).toFixed(2),
      participant_count: Number(summaryResult.rows[0]?.participant_count ?? participants.length),
      server_time: clock().toISOString(),
    };
  });
}
