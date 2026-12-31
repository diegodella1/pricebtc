import { createHash } from "node:crypto";
import { mkdir, appendFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

const WaitlistSchema = z.object({
  email: z.string().email().trim().toLowerCase(),
  xHandle: z.string().trim().max(100).optional(),
});

const MAX_TRACKED_IPS = 10_000;
const MAX_WAITLIST_FILE_BYTES = 10 * 1024 * 1024;
const submissionsByIp = new Map<string, number>();
const seenEmails = new Set<string>();
let rateLimitWindow = 0;

function getAllowedOrigins(): string[] {
  const isProduction = process.env.NODE_ENV === "production" || process.env.APP_ENV === "production";
  const allowed = new Set<string>();

  allowed.add("https://priceb.tc");

  const publicSiteUrl = process.env.PUBLIC_SITE_URL;
  if (publicSiteUrl) {
    try {
      allowed.add(new URL(publicSiteUrl).origin);
    } catch {
      // Invalid URL, skip
    }
  }

  if (!isProduction) {
    allowed.add("http://localhost:3478");
    allowed.add("http://127.0.0.1:3478");
    allowed.add("http://localhost:5173");
    allowed.add("http://127.0.0.1:5173");
  }

  return Array.from(allowed);
}

function isRateLimited(ip: string, reply: FastifyReply): boolean {
  const window = Math.floor(Date.now() / 60000);
  if (window !== rateLimitWindow) {
    submissionsByIp.clear();
    rateLimitWindow = window;
  }

  const count = submissionsByIp.get(ip) ?? 0;
  if (count >= 3 || (count === 0 && submissionsByIp.size >= MAX_TRACKED_IPS)) {
    reply.header("Retry-After", "60");
    return true;
  }
  submissionsByIp.set(ip, count + 1);
  return false;
}

export async function registerWaitlistRoutes(
  app: FastifyInstance,
  dataDir: string,
): Promise<void> {
  const waitlistDir = join(dataDir, "waitlist");
  await mkdir(waitlistDir, { recursive: true });

  app.post(
    "/api/waitlist",
    async (request: FastifyRequest, reply: FastifyReply) => {
      const ip = request.ip;
      if (isRateLimited(ip, reply)) {
        return reply.code(429).send({ code: "RATE_LIMITED", error: "Please wait before trying again." });
      }

      const origin = request.headers.origin;
      const allowedOrigins = getAllowedOrigins();
      if (!origin || !allowedOrigins.includes(origin)) {
        return reply.code(403).send({ error: "Invalid origin" });
      }

      let data: z.infer<typeof WaitlistSchema>;
      try {
        data = WaitlistSchema.parse(request.body);
      } catch {
        return reply.code(400).send({ error: "Invalid input" });
      }

      const emailHash = createHash("sha256").update(data.email).digest("hex").slice(0, 12);
      if (seenEmails.has(emailHash)) {
        return reply.send({ success: true });
      }

      const timestamp = new Date().toISOString();
      const entry = JSON.stringify({
        email: data.email,
        xHandle: data.xHandle || null,
        timestamp,
        ip,
      });

      try {
        const logFile = join(waitlistDir, "entries.jsonl");
        const existingSize = await stat(logFile).then((s) => s.size).catch(() => 0);
        if (existingSize >= MAX_WAITLIST_FILE_BYTES) {
          app.log.warn("Waitlist file size cap reached");
          return reply.code(503).send({ error: "Waitlist temporarily full" });
        }
        await appendFile(logFile, entry + "\n", { encoding: "utf8", mode: 0o600 });
        if (seenEmails.size >= 50_000) seenEmails.clear();
        seenEmails.add(emailHash);
        app.log.info({ emailHash, hasHandle: Boolean(data.xHandle) }, "Waitlist submission");
        return reply.send({ success: true });
      } catch (error) {
        app.log.error({ error }, "Failed to save waitlist entry");
        return reply.code(500).send({ error: "Failed to save entry" });
      }
    },
  );
}
