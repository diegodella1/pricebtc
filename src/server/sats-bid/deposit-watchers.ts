import type pg from "pg";
import { bidConfig, type BidConfig } from "./config.js";
import { TRON_USDT_CONTRACT, type AssetType } from "./crypto-sponsors.js";
import { WATCHED_ASSET_TYPES } from "./sponsor-copy.js";
import {
  isWatcherCoolingDown,
  watcherCooldownPolicyFromConfig,
  watcherCooldownSeconds,
  watcherHealthSnapshot,
  type WatcherCooldownPolicy,
  type WatcherHealthState,
} from "./watcher-cooldown.js";

export function isTransientDbError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code)
      : "";
  return (
    /connection timeout/i.test(message) ||
    /Connection terminated/i.test(message) ||
    /recovery mode/i.test(message) ||
    /ECONNRESET/i.test(message) ||
    /connection lost/i.test(message) ||
    /timeout expired/i.test(message) ||
    code === "ETIMEDOUT" ||
    code === "ECONNRESET" ||
    code === "57P01" ||
    code === "57P03" ||
    code === "08006" ||
    code === "08001" ||
    code === "08003"
  );
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });

export async function withDbRetry<T>(
  operation: () => Promise<T>,
  {
    attempts = 3,
    delayMs = process.env.VITEST ? 0 : 100,
    sleep = defaultSleep,
  }: {
    attempts?: number;
    delayMs?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (!isTransientDbError(error) || attempt === attempts - 1) throw error;
      console.warn(
        `Transient DB error (attempt ${attempt + 1}/${attempts}); retrying`,
        error,
      );
      await sleep(delayMs * 2 ** attempt);
    }
  }
  throw lastError;
}

interface DepositTransaction {
  txHash: string;
  amount: string;
  timestamp: number;
}

interface WatcherCursor {
  asset_type: AssetType;
  last_tx_hash: string | null;
  last_poll_at: Date;
  consecutive_errors: number;
}

export async function getWatcherCursor(
  pool: pg.Pool,
  assetType: AssetType,
): Promise<WatcherCursor> {
  return withDbRetry(async () => {
    const result = await pool.query(
      "SELECT last_tx_hash, last_poll_at, consecutive_errors FROM deposit_watcher_cursors WHERE asset_type=$1",
      [assetType],
    );

    if (result.rowCount && result.rowCount > 0) {
      return {
        asset_type: assetType,
        last_tx_hash: result.rows[0].last_tx_hash,
        last_poll_at: result.rows[0].last_poll_at,
        consecutive_errors: result.rows[0].consecutive_errors,
      };
    }

    await pool.query(
      `INSERT INTO deposit_watcher_cursors (asset_type, last_tx_hash, last_poll_at, consecutive_errors)
       VALUES ($1, NULL, now(), 0)
       ON CONFLICT (asset_type) DO NOTHING`,
      [assetType],
    );

    return {
      asset_type: assetType,
      last_tx_hash: null,
      last_poll_at: new Date(),
      consecutive_errors: 0,
    };
  });
}

export async function updateWatcherCursor(
  pool: pg.Pool,
  assetType: AssetType,
  lastTxHash: string | null,
  error: boolean = false,
): Promise<void> {
  await withDbRetry(async () => {
    if (error) {
      await pool.query(
        "UPDATE deposit_watcher_cursors SET last_poll_at=now(), consecutive_errors=consecutive_errors+1 WHERE asset_type=$1",
        [assetType],
      );
    } else {
      await pool.query(
        "UPDATE deposit_watcher_cursors SET last_tx_hash=$2, last_poll_at=now(), consecutive_errors=0 WHERE asset_type=$1",
        [assetType, lastTxHash],
      );
    }
  });
}

export type WatcherHealth = {
  lastPollAgeSec: number | null;
  consecutiveErrors: number;
  state: WatcherHealthState;
  nextRetryInSec: number;
};

function emptyWatcherHealth(
  policy: WatcherCooldownPolicy,
  now: Date,
): Record<AssetType, WatcherHealth> {
  return Object.fromEntries(
    WATCHED_ASSET_TYPES.map((asset) => [asset, watcherHealthSnapshot(null, 0, now, policy)]),
  ) as Record<AssetType, WatcherHealth>;
}

function safeDefaultWatcherPolicy(): WatcherCooldownPolicy {
  try {
    return watcherCooldownPolicyFromConfig(bidConfig());
  } catch {
    return {
      errorThreshold: 5,
      cooldownBaseSeconds: 60,
      cooldownMaxSeconds: 1800,
    };
  }
}

export async function getWatcherHealth(
  pool: pg.Pool | null | undefined,
  now: Date = new Date(),
  policy: WatcherCooldownPolicy = safeDefaultWatcherPolicy(),
): Promise<Record<AssetType, WatcherHealth>> {
  const empty = emptyWatcherHealth(policy, now);

  if (!pool) return empty;

  try {
    const result = await pool.query(
      "SELECT asset_type, last_poll_at, consecutive_errors FROM deposit_watcher_cursors",
    );
    const watchers = { ...empty };
    for (const row of result.rows) {
      const asset = row.asset_type as AssetType;
      if (!WATCHED_ASSET_TYPES.includes(asset)) continue;
      watchers[asset] = watcherHealthSnapshot(
        row.last_poll_at,
        Number(row.consecutive_errors) || 0,
        now,
        policy,
      );
    }
    return watchers;
  } catch (error) {
    console.warn("Failed to read watcher health", error);
    return empty;
  }
}

async function matchTransactionToIntent(
  pool: pg.Pool,
  assetType: AssetType,
  depositAddress: string,
  txHash: string,
  clock: () => Date = () => new Date(),
): Promise<boolean> {
  const existing = await pool.query(
    "SELECT id FROM crypto_sponsors WHERE asset_type=$1 AND deposit_address=$2 AND tx_hash=$3",
    [assetType, depositAddress, txHash],
  );

  if (existing.rowCount && existing.rowCount > 0) {
    return false;
  }

  const cutoff = new Date(clock().getTime() - 2 * 60 * 60 * 1000);
  const result = await pool.query(
    `UPDATE crypto_sponsors
     SET tx_hash=$3, validation_status='pending', validated_at=$4
     WHERE id = (
       SELECT id FROM crypto_sponsors
       WHERE asset_type=$1
         AND deposit_address=$2
         AND validation_status='watching'
         AND tx_hash IS NULL
         AND created_at >= $5
       ORDER BY created_at ASC
       LIMIT 1
       FOR UPDATE SKIP LOCKED
     )
     RETURNING id`,
    [assetType, depositAddress, txHash, clock(), cutoff],
  );

  return result.rowCount !== null && result.rowCount > 0;
}

async function fetchTronscanDeposits(
  config: BidConfig,
  address: string,
  cursor: WatcherCursor,
): Promise<DepositTransaction[]> {
  const url = `${config.TRONSCAN_API_URL}/api/token_trc20/transfers?relatedAddress=${address}&limit=20&sort=-timestamp`;
  const headers: Record<string, string> = {};
  if (config.TRONSCAN_API_KEY) {
    headers["TRON-PRO-API-KEY"] = config.TRONSCAN_API_KEY;
  }

  const response = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
  if (!response.ok) {
    throw new Error(`Tronscan API error: ${response.status}`);
  }

  const data = await response.json();
  const transfers = data.token_transfers || [];

  const deposits: DepositTransaction[] = [];
  for (const transfer of transfers) {
    if (
      transfer.to_address === address &&
      transfer.confirmed &&
      transfer.contract_address === TRON_USDT_CONTRACT &&
      transfer.transaction_id
    ) {
      if (cursor.last_tx_hash && transfer.transaction_id === cursor.last_tx_hash) {
        break;
      }
      deposits.push({
        txHash: transfer.transaction_id,
        amount: transfer.quant || "0",
        timestamp: transfer.block_ts || Date.now(),
      });
    }
  }

  return deposits.reverse();
}

async function fetchSolanaDeposits(
  config: BidConfig,
  address: string,
  cursor: WatcherCursor,
): Promise<DepositTransaction[]> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (config.SOLANA_RPC_TOKEN) {
    headers["Authorization"] = `Bearer ${config.SOLANA_RPC_TOKEN}`;
  }

  const response = await fetch(config.SOLANA_RPC_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getSignaturesForAddress",
      params: [address, { limit: 20, commitment: "finalized" }],
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`Solana RPC error: ${response.status}`);
  }

  const data = await response.json();
  if (data.error || !data.result) {
    throw new Error(`Solana RPC error: ${data.error?.message || "Unknown"}`);
  }

  const signatures = data.result || [];
  const deposits: DepositTransaction[] = [];

  for (const sig of signatures) {
    if (cursor.last_tx_hash && sig.signature === cursor.last_tx_hash) {
      break;
    }

    if (!sig.err) {
      deposits.push({
        txHash: sig.signature,
        amount: "0",
        timestamp: sig.blockTime || Math.floor(Date.now() / 1000),
      });
    }
  }

  return deposits.reverse();
}

async function fetchBitcoinDeposits(
  config: BidConfig,
  address: string,
  cursor: WatcherCursor,
): Promise<DepositTransaction[]> {
  const url = `${config.BITCOIN_EXPLORER_URL}/address/${address}/txs`;
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });

  if (!response.ok) {
    throw new Error(`Bitcoin explorer error: ${response.status}`);
  }

  const txs = await response.json();
  const deposits: DepositTransaction[] = [];

  for (const tx of txs) {
    if (cursor.last_tx_hash && tx.txid === cursor.last_tx_hash) {
      break;
    }

    const output = tx.vout?.find((o: { scriptpubkey_address: string }) =>
      o.scriptpubkey_address === address
    );

    if (output && output.value > 0) {
      deposits.push({
        txHash: tx.txid,
        amount: String(output.value),
        timestamp: tx.status?.block_time || Math.floor(Date.now() / 1000),
      });
    }
  }

  return deposits.reverse();
}

export async function runDepositWatchers(
  pool: pg.Pool,
  config: BidConfig,
  clock: () => Date = () => new Date(),
) {
  const watchers: Array<{
    asset: AssetType;
    address: string;
    fetcher: (config: BidConfig, address: string, cursor: WatcherCursor) => Promise<DepositTransaction[]>;
  }> = [];

  if (config.SPONSOR_ADDR_USDT_TRC20) {
    watchers.push({
      asset: "USDT_TRC20",
      address: config.SPONSOR_ADDR_USDT_TRC20,
      fetcher: fetchTronscanDeposits,
    });
  }

  if (config.SPONSOR_ADDR_USDC_SOL) {
    watchers.push({
      asset: "USDC_SOL",
      address: config.SPONSOR_ADDR_USDC_SOL,
      fetcher: fetchSolanaDeposits,
    });
  }

  if (config.SPONSOR_ADDR_BTC) {
    watchers.push({
      asset: "BTC",
      address: config.SPONSOR_ADDR_BTC,
      fetcher: fetchBitcoinDeposits,
    });
  }

  const policy = watcherCooldownPolicyFromConfig(config);
  const now = clock();

  for (const watcher of watchers) {
    await pollWatchedAsset(pool, config, watcher, policy, now, clock);
  }
}

async function pollWatchedAsset(
  pool: pg.Pool,
  config: BidConfig,
  watcher: {
    asset: AssetType;
    address: string;
    fetcher: (
      config: BidConfig,
      address: string,
      cursor: WatcherCursor,
    ) => Promise<DepositTransaction[]>;
  },
  policy: WatcherCooldownPolicy,
  now: Date,
  clock: () => Date,
) {
  let cursor: WatcherCursor | undefined;
  try {
    cursor = await getWatcherCursor(pool, watcher.asset);

    if (isWatcherCoolingDown(cursor.last_poll_at, cursor.consecutive_errors, now, policy)) {
      return;
    }

    const recovering = cursor.consecutive_errors >= policy.errorThreshold;
    const deposits = await watcher.fetcher(config, watcher.address, cursor);

    // On very first run (no cursor yet), seed cursor at tip without backfilling old historical deposits
    if (cursor.last_tx_hash === null && deposits.length > 0) {
      await updateWatcherCursor(pool, watcher.asset, deposits[deposits.length - 1]!.txHash);
    } else {
      const lastMatchedHash = await matchDeposits(pool, watcher, deposits, clock);
      await updateWatcherCursor(
        pool,
        watcher.asset,
        lastMatchedHash ?? cursor.last_tx_hash,
      );
    }
    if (recovering) {
      console.info(`${watcher.asset} watcher recovered after cooldown`);
    }
  } catch (error) {
    await recordWatcherPollError(pool, watcher.asset, cursor, policy, error);
  }
}

async function matchDeposits(
  pool: pg.Pool,
  watcher: { asset: AssetType; address: string },
  deposits: DepositTransaction[],
  clock: () => Date,
): Promise<string | null> {
  let lastMatchedHash: string | null = null;
  for (const deposit of deposits) {
    const matched = await matchTransactionToIntent(
      pool,
      watcher.asset,
      watcher.address,
      deposit.txHash,
      clock,
    );
    if (matched) {
      lastMatchedHash = deposit.txHash;
      console.log(`Matched ${watcher.asset} tx ${deposit.txHash} to watching intent`);
    }
  }
  return lastMatchedHash;
}

async function recordWatcherPollError(
  pool: pg.Pool,
  asset: AssetType,
  cursor: WatcherCursor | undefined,
  policy: WatcherCooldownPolicy,
  error: unknown,
) {
  if (isTransientDbError(error)) {
    console.warn(
      `Transient DB error for ${asset} watcher; not counting against consecutive_errors`,
      error,
    );
    return;
  }
  console.error(`Deposit watcher error for ${asset}:`, error);
  try {
    await updateWatcherCursor(pool, asset, null, true);
    const nextErrors = (cursor?.consecutive_errors ?? 0) + 1;
    if (nextErrors >= policy.errorThreshold) {
      const cooldownSec = watcherCooldownSeconds(nextErrors, policy);
      console.warn(
        `${asset} watcher entered cooldown for ${cooldownSec}s after ${nextErrors} consecutive errors`,
      );
    }
  } catch (cursorError) {
    console.warn(
      `Failed to record ${asset} watcher error without incrementing after a DB fault`,
      cursorError,
    );
  }
}

export function startDepositWatchers(
  pool: pg.Pool,
  config: BidConfig,
  intervalMs = 30000,
) {
  let running = false;

  const run = async () => {
    if (running) return;
    running = true;
    try {
      await runDepositWatchers(pool, config);
    } catch (error) {
      console.error("Deposit watchers error:", error);
    } finally {
      running = false;
    }
  };

  void run();
  const interval = setInterval(run, intervalMs);

  return () => clearInterval(interval);
}
