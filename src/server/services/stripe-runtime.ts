import { database } from "../sats-bid/db.js";
import { createStripeClient, isStripeConfigured, parseStripeConfig, type StripeConfig } from "./stripe-config.js";
import { SubscriptionService } from "./subscription-service.js";
import type { Pool } from "pg";
import type Stripe from "stripe";

export interface StripeRuntime {
  stripe: Stripe;
  subscriptions: SubscriptionService;
  config: StripeConfig;
  pool: Pool;
  ownsPool: boolean;
}

export function createStripeRuntime(
  databaseUrl: string | undefined,
  sharedPool?: Pool | null,
): StripeRuntime | null {
  const config = parseStripeConfig();

  if (!databaseUrl && !sharedPool) {
    process.stderr.write("Stripe integration disabled: DATABASE_URL not configured\n");
    return null;
  }

  if (!isStripeConfigured(config)) {
    process.stderr.write("Stripe integration disabled: STRIPE_* configuration incomplete\n");
    return null;
  }

  const stripe = createStripeClient(config);
  if (!stripe) {
    process.stderr.write("Stripe integration disabled: STRIPE_SECRET_KEY not configured\n");
    return null;
  }

  const pool = sharedPool ?? database(databaseUrl!);
  const ownsPool = !sharedPool;
  const subscriptions = new SubscriptionService(pool);

  return {
    stripe,
    subscriptions,
    config,
    pool,
    ownsPool,
  };
}
