import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type Stripe from "stripe";
import { z } from "zod";
import type { SubscriptionService } from "./services/subscription-service.js";
import type { StripeConfig } from "./services/stripe-config.js";

const CREATE_CHECKOUT_SCHEMA = z.object({
  tier: z.enum(["pro", "business"]),
  interval: z.enum(["monthly", "yearly"]).default("monthly"),
});

interface StripeRouteOptions {
  stripe: Stripe;
  config: StripeConfig;
  subscriptions: SubscriptionService;
}

function resolveConfiguredPriceId(
  config: StripeConfig,
  tier: "pro" | "business",
  interval: "monthly" | "yearly",
): string | null {
  if (tier === "pro") {
    return interval === "yearly"
      ? (config.STRIPE_PRICE_PRO_YEARLY ?? null)
      : (config.STRIPE_PRICE_PRO_MONTHLY ?? null);
  }
  return interval === "yearly"
    ? (config.STRIPE_PRICE_BUSINESS_YEARLY ?? null)
    : (config.STRIPE_PRICE_BUSINESS_MONTHLY ?? null);
}

function resolveTierFromPriceId(
  config: StripeConfig,
  priceId: string | undefined,
  fallbackMetadataTier?: string,
): "pro" | "business" {
  if (priceId) {
    if (
      priceId === config.STRIPE_PRICE_BUSINESS_MONTHLY ||
      priceId === config.STRIPE_PRICE_BUSINESS_YEARLY
    ) {
      return "business";
    }
    if (
      priceId === config.STRIPE_PRICE_PRO_MONTHLY ||
      priceId === config.STRIPE_PRICE_PRO_YEARLY
    ) {
      return "pro";
    }
  }
  return fallbackMetadataTier === "business" ? "business" : "pro";
}

export function registerStripeRoutes(
  app: FastifyInstance,
  options: StripeRouteOptions
): void {
  const { stripe, config, subscriptions } = options;
  const expectedOrigin = new URL(config.PUBLIC_SITE_URL).origin;

  app.post("/api/stripe/create-checkout-session", async (request: FastifyRequest, reply: FastifyReply) => {
    const parsed = CREATE_CHECKOUT_SCHEMA.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        code: "INVALID_INPUT",
        message: "Invalid checkout tier or billing interval",
      });
    }

    const { tier, interval } = parsed.data;
    const priceId = resolveConfiguredPriceId(config, tier, interval);
    if (!priceId) {
      return reply.code(400).send({
        code: "PRICE_UNAVAILABLE",
        message: "Requested plan interval is not configured",
      });
    }

    try {
      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        payment_method_types: ["card"],
        line_items: [
          {
            price: priceId,
            quantity: 1,
          },
        ],
        success_url: `${config.PUBLIC_SITE_URL}/pricing?success=true&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${config.PUBLIC_SITE_URL}/pricing?canceled=true`,
        metadata: { tier },
        subscription_data: {
          metadata: { tier },
        },
        allow_promotion_codes: true,
        billing_address_collection: "required",
      });

      return { url: session.url };
    } catch (error) {
      request.log.error({ error }, "Failed to create checkout session");
      return reply.code(500).send({
        code: "CHECKOUT_ERROR",
        message: "Failed to create checkout session",
      });
    }
  });

  app.post("/api/stripe/create-portal-session", async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.headers.origin && request.headers.origin !== expectedOrigin) {
      return reply.code(403).send({
        code: "FORBIDDEN",
        message: "Request origin could not be verified",
      });
    }

    const authHeader = request.headers.authorization;
    if (typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
      return reply.code(401).send({
        code: "UNAUTHORIZED",
        message: "Valid API key bearer token required",
      });
    }

    const apiKey = await subscriptions.verifyApiKey(authHeader.slice(7).trim());
    if (!apiKey) {
      return reply.code(401).send({
        code: "UNAUTHORIZED",
        message: "Invalid or revoked API key",
      });
    }

    const user = await subscriptions.getUserById(apiKey.userId);
    if (!user?.stripeCustomerId) {
      return reply.code(404).send({
        code: "CUSTOMER_NOT_FOUND",
        message: "No billing profile linked to this account",
      });
    }

    try {
      const session = await stripe.billingPortal.sessions.create({
        customer: user.stripeCustomerId,
        return_url: `${config.PUBLIC_SITE_URL}/pricing`,
      });

      return { url: session.url };
    } catch (error) {
      request.log.error({ error }, "Failed to create portal session");
      return reply.code(500).send({
        code: "PORTAL_ERROR",
        message: "Failed to create portal session",
      });
    }
  });

  void app.register(async (webhook) => {
    webhook.removeContentTypeParser("application/json");
    webhook.addContentTypeParser(
      "application/json",
      { parseAs: "buffer", bodyLimit: 256 * 1024 },
      (_request, body, done) => done(null, body),
    );

    webhook.post(
      "/api/stripe/webhook",
      { bodyLimit: 256 * 1024, config: { rateLimit: false } },
      async (request: FastifyRequest, reply: FastifyReply) => {
        const signature = request.headers["stripe-signature"];

        if (typeof signature !== "string" || !signature || !config.STRIPE_WEBHOOK_SECRET) {
          return reply.code(400).send({ code: "INVALID_SIGNATURE", message: "Missing signature" });
        }

        if (!Buffer.isBuffer(request.body) && typeof request.body !== "string") {
          return reply.code(400).send({ code: "INVALID_PAYLOAD", message: "Raw webhook payload required" });
        }

        let event: Stripe.Event;

        try {
          event = stripe.webhooks.constructEvent(
            request.body,
            signature,
            config.STRIPE_WEBHOOK_SECRET
          );
        } catch (error) {
          request.log.error({ error }, "Webhook signature verification failed");
          return reply.code(400).send({ code: "INVALID_SIGNATURE", message: "Invalid signature" });
        }

        try {
          await handleStripeEvent(event, subscriptions, config, request);
          return { received: true };
        } catch (error) {
          request.log.error({ error, eventType: event.type }, "Failed to process webhook event");
          return reply.code(500).send({ code: "WEBHOOK_ERROR", message: "Failed to process event" });
        }
      },
    );
  });
}

async function handleStripeEvent(
  event: Stripe.Event,
  subscriptions: SubscriptionService,
  config: StripeConfig,
  request: FastifyRequest
): Promise<void> {
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;

      if (session.mode === "subscription" && session.customer && session.customer_details?.email) {
        const user = await subscriptions.findOrCreateUser(
          session.customer_details.email,
          session.customer as string
        );

        if (session.subscription) {
          const subscription = await request.server.stripe.subscriptions.retrieve(
            session.subscription as string
          );

          const priceId = subscription.items.data[0]?.price?.id;
          if (!priceId) {
            request.log.warn({ subscriptionId: subscription.id }, "Subscription missing price item");
            return;
          }

          const tier = resolveTierFromPriceId(config, priceId, session.metadata?.tier);
          const periodEnd = (subscription as unknown as { current_period_end?: number }).current_period_end;

          await subscriptions.upsertSubscription(
            user.id,
            subscription.id,
            priceId,
            tier,
            subscription.status,
            periodEnd ? new Date(periodEnd * 1000) : null
          );
        }
      }
      break;
    }

    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const subscription = event.data.object as Stripe.Subscription;

      const user = await subscriptions.getUserByStripeCustomerId(subscription.customer as string);

      if (user) {
        await subscriptions.updateSubscriptionStatus(
          subscription.id,
          subscription.status,
          subscription.cancel_at_period_end
        );
      }
      break;
    }

    case "invoice.payment_succeeded": {
      const invoice = event.data.object as Stripe.Invoice;
      const invoiceSubscription = (invoice as unknown as { subscription?: string }).subscription;

      if (invoiceSubscription && typeof invoiceSubscription === "string") {
        const subscription = await request.server.stripe.subscriptions.retrieve(
          invoiceSubscription
        );

        const user = await subscriptions.getUserByStripeCustomerId(subscription.customer as string);

        if (user) {
          const priceId = subscription.items.data[0]?.price?.id;
          if (!priceId) {
            request.log.warn({ subscriptionId: subscription.id }, "Renewal subscription missing price item");
            return;
          }
          const tier = resolveTierFromPriceId(config, priceId, subscription.metadata?.tier);
          const periodEnd = (subscription as unknown as { current_period_end?: number }).current_period_end;

          await subscriptions.upsertSubscription(
            user.id,
            subscription.id,
            priceId,
            tier,
            subscription.status,
            periodEnd ? new Date(periodEnd * 1000) : null
          );
        }
      }
      break;
    }

    default:
      request.log.info({ eventType: event.type }, "Unhandled webhook event type");
  }
}

declare module "fastify" {
  interface FastifyInstance {
    stripe: Stripe;
  }
}
