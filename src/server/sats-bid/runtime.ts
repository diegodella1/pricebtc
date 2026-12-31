import { bidConfig } from "./config.js";
import { database } from "./db.js";
import { BTCPayPaymentProvider, MockPaymentProvider } from "./provider.js";
import { BidService } from "./service.js";
import { startCryptoValidationWorker } from "./crypto-validation-worker.js";
import { startDepositWatchers } from "./deposit-watchers.js";

export function createBidRuntime(
  getBtcPrice?: () => Promise<number>,
  options: { startBackgroundWorkers?: boolean } = {},
) {
  const { startBackgroundWorkers = true } = options;
  const config = bidConfig();
  if (!config.DATABASE_URL) return null;
  const pool = database(config.DATABASE_URL);
  pool.on("error", (error) => {
    process.stderr.write(
      `Sats Bid database pool error: ${error.message}; reconnecting on demand\n`,
    );
  });
  const provider =
    config.PAYMENT_PROVIDER === "mock"
      ? new MockPaymentProvider(pool, config.MOCK_WEBHOOK_SECRET)
      : new BTCPayPaymentProvider(config);
  const service = new BidService(pool, config, provider);

  const stopCryptoWorker =
    startBackgroundWorkers && getBtcPrice
      ? startCryptoValidationWorker(pool, config, getBtcPrice)
      : () => {};

  const stopDepositWatchers = startBackgroundWorkers
    ? startDepositWatchers(pool, config)
    : () => {};

  return {
    service,
    pool,
    getBtcPrice: getBtcPrice || (async () => 0),
    stop: () => {
      stopCryptoWorker();
      stopDepositWatchers();
    },
  };
}
