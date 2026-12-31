import { randomUUID } from "node:crypto";
import type pg from "pg";
import { BidError } from "./domain.js";
import type { BidConfig } from "./config.js";
import { transaction } from "./db.js";
import { parseClaimAssetList } from "./sponsor-copy.js";

export type AssetType = "USDT_TRC20" | "USDC_SOL" | "BTC";

export const TRON_USDT_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
export const SOLANA_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export interface CryptoSponsor {
  id: string;
  session_id: string;
  participant_id: string | null;
  name: string;
  description: string;
  url: string;
  normalized_domain: string;
  logo_asset_id: string | null;
  asset_type: AssetType;
  deposit_address: string;
  tx_hash: string | null;
  amount_units: string;
  amount_usd: string;
  btc_usd_rate: string | null;
  validation_status: "watching" | "pending" | "validating" | "confirmed" | "rejected" | "failed";
  confirmations: number;
  required_confirmations: number;
  explorer_data: object | null;
  validation_error: string | null;
  created_at: Date;
  validated_at: Date | null;
  confirmed_at: Date | null;
}

export interface AssetConfig {
  type: AssetType;
  address: string;
  minUsd: number;
  confirmations: number;
  label: string;
  network: string;
  warningMessage: string;
  confirmationWaitMessage: string;
}

export interface TxValidationResult {
  amount: string;
  amountUsd?: number;
  confirmations: number;
  valid: boolean;
  retryable?: boolean;
  error?: string;
}

export function getAvailableAssets(config: BidConfig): AssetConfig[] {
  const assets: AssetConfig[] = [];

  if (config.SPONSOR_ADDR_USDT_TRC20) {
    assets.push({
      type: "USDT_TRC20",
      address: config.SPONSOR_ADDR_USDT_TRC20,
      minUsd: config.SPONSOR_MIN_USD_USDT,
      confirmations: config.SPONSOR_CONFIRM_USDT_TRC20,
      label: "USDT",
      network: "TRC20 (Tron)",
      warningMessage: "⚠️ Send only USDT on TRC20 network. Other networks will result in lost funds.",
      confirmationWaitMessage: `Typically ~${Math.ceil(config.SPONSOR_CONFIRM_USDT_TRC20 * 3 / 60)} minutes (${config.SPONSOR_CONFIRM_USDT_TRC20} Tron blocks @ ~3 sec/block)`,
    });
  }

  if (config.SPONSOR_ADDR_USDC_SOL) {
    assets.push({
      type: "USDC_SOL",
      address: config.SPONSOR_ADDR_USDC_SOL,
      minUsd: config.SPONSOR_MIN_USD_USDC,
      confirmations: config.SPONSOR_CONFIRM_USDC_SOL,
      label: "USDC",
      network: "Solana",
      warningMessage: "⚠️ Send only USDC on Solana network. Other networks will result in lost funds.",
      confirmationWaitMessage: `Typically ~${Math.ceil(config.SPONSOR_CONFIRM_USDC_SOL * 0.4 / 60)} minutes (${config.SPONSOR_CONFIRM_USDC_SOL} Solana slots @ ~0.4 sec/slot)`,
    });
  }

  if (config.SPONSOR_ADDR_BTC) {
    assets.push({
      type: "BTC",
      address: config.SPONSOR_ADDR_BTC,
      minUsd: config.SPONSOR_MIN_USD_BTC,
      confirmations: config.SPONSOR_CONFIRM_BTC,
      label: "BTC",
      network: "Bitcoin Mainnet",
      warningMessage: "⚠️ Send only Bitcoin on mainnet. Testnet or other coins will result in lost funds.",
      confirmationWaitMessage: `Typically ~${Math.ceil(config.SPONSOR_CONFIRM_BTC * 10)} minutes (${config.SPONSOR_CONFIRM_BTC} blocks @ ~10 min/block)`,
    });
  }

  return assets;
}

export function getWatchedAssets(config: BidConfig): AssetConfig[] {
  return getAvailableAssets(config);
}

export function getClaimableAssets(config: BidConfig): AssetConfig[] {
  const watched = getAvailableAssets(config);
  const claimed = parseClaimAssetList(config.SPONSOR_CLAIM_ASSETS);
  if (claimed == null) return watched;
  const allow = new Set(claimed);
  return watched.filter((asset) => allow.has(asset.type));
}

export interface CryptoPaymentInput {
  name: string;
  description: string;
  url: string;
  normalized_domain: string;
  logo_asset_id?: string | null;
  asset_type: AssetType;
  tx_hash?: string | null;
}

export function isValidTxHash(assetType: AssetType, txHash: string): boolean {
  if (assetType === "USDC_SOL") {
    return /^[1-9A-HJ-NP-Za-km-z]{64,96}$/.test(txHash);
  }
  return /^[a-fA-F0-9]{64}$/.test(txHash);
}

export async function createCryptoPayment(
  pool: pg.Pool,
  config: BidConfig,
  sessionId: string,
  input: CryptoPaymentInput,
  clock: () => Date = () => new Date(),
): Promise<CryptoSponsor> {
  const assets = getClaimableAssets(config);
  const asset = assets.find((a) => a.type === input.asset_type);

  if (!asset) {
    throw new BidError(
      "ASSET_UNAVAILABLE",
      "This payment method is not currently available.",
      422,
    );
  }

  const trimmedHash = input.tx_hash?.trim() || null;

  if (trimmedHash) {
    if (!isValidTxHash(input.asset_type, trimmedHash)) {
      throw new BidError(
        "INVALID_TX_HASH",
        input.asset_type === "BTC"
          ? "Invalid Bitcoin transaction hash format."
          : input.asset_type === "USDC_SOL"
            ? "Invalid Solana transaction signature format."
            : "Invalid transaction hash format.",
        422,
      );
    }

    const existing = await pool.query(
      "SELECT id, validation_status FROM crypto_sponsors WHERE asset_type=$1 AND deposit_address=$2 AND tx_hash=$3",
      [input.asset_type, asset.address, trimmedHash],
    );

    if (existing.rowCount && existing.rowCount > 0) {
      const row = existing.rows[0];
      throw new BidError(
        "DUPLICATE_TX",
        row.validation_status === "rejected"
          ? "This transaction was already rejected."
          : "This transaction has already been submitted.",
        409,
      );
    }
  }

  return transaction(pool, async (sql) => {
    if (input.logo_asset_id) {
      const ownedAsset = await sql.query(
        "SELECT 1 FROM assets WHERE id=$1 AND session_id=$2",
        [input.logo_asset_id, sessionId],
      );
      if (!ownedAsset.rowCount) {
        throw new BidError("INVALID_ASSET", "Logo does not belong to this session.", 422);
      }
    }

    const id = randomUUID();
    const status = trimmedHash ? "pending" : "watching";

    await sql.query(
      `INSERT INTO crypto_sponsors(
        id, session_id, name, description, url, normalized_domain,
        logo_asset_id, asset_type, deposit_address, tx_hash,
        amount_units, amount_usd, required_confirmations,
        validation_status, confirmations, created_at
      ) VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, '0', 0, $11, $12, 0, $13)`,
      [
        id,
        sessionId,
        input.name,
        input.description,
        input.url,
        input.normalized_domain,
        input.logo_asset_id || null,
        input.asset_type,
        asset.address,
        trimmedHash,
        asset.confirmations,
        status,
        clock(),
      ],
    );

    const result = await sql.query<CryptoSponsor>(
      "SELECT * FROM crypto_sponsors WHERE id=$1",
      [id],
    );

    return result.rows[0]!;
  });
}

export async function getCryptoPayment(
  pool: pg.Pool | pg.PoolClient,
  id: string,
): Promise<CryptoSponsor | null> {
  const result = await pool.query<CryptoSponsor>(
    "SELECT * FROM crypto_sponsors WHERE id=$1",
    [id],
  );
  return result.rows[0] || null;
}

export async function validateTronscanTx(
  config: BidConfig,
  address: string,
  txHash: string,
): Promise<TxValidationResult> {
  const url = `${config.TRONSCAN_API_URL}/api/transaction-info?hash=${encodeURIComponent(txHash)}`;
  const headers: Record<string, string> = {};
  if (config.TRONSCAN_API_KEY) {
    headers["TRON-PRO-API-KEY"] = config.TRONSCAN_API_KEY;
  }

  const response = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
  if (!response.ok) {
    return { amount: "0", confirmations: 0, valid: false, retryable: true, error: "Explorer API error" };
  }

  const data = await response.json();

  if (data.contractRet && data.contractRet !== "SUCCESS") {
    return { amount: "0", confirmations: data.confirmations || 0, valid: false, error: `Transaction failed (${data.contractRet})` };
  }

  if (!data.confirmed) {
    return { amount: "0", confirmations: Number(data.confirmations) || 0, valid: true, retryable: true };
  }

  // Prefer verified TRC20 Transfer event logs matching exact official USDT contract & recipient
  const trc20Events = Array.isArray(data.trc20TransferInfo) ? data.trc20TransferInfo : [];
  if (trc20Events.length > 0) {
    let total = 0n;
    for (const ev of trc20Events) {
      if (
        ev.contract_address === TRON_USDT_CONTRACT &&
        ev.to_address === address &&
        (ev.decimals === undefined || Number(ev.decimals) === 6) &&
        typeof ev.amount_str === "string" &&
        /^\d+$/.test(ev.amount_str)
      ) {
        total += BigInt(ev.amount_str);
      }
    }
    if (total <= 0n) {
      return { amount: "0", confirmations: Number(data.confirmations) || 0, valid: false, error: "No official USDT TRC20 transfer to deposit address" };
    }
    return { amount: total.toString(), confirmations: Number(data.confirmations) || 0, valid: true };
  }

  // Fallback to trigger_info ONLY if exact USDT contract + transfer method + exact recipient match
  const trigger = data.trigger_info;
  const contractAddress = trigger?.contract_address;
  const methodName = String(trigger?.methodName ?? trigger?.method ?? "");
  const recipient = trigger?.parameter?._to;
  const value = trigger?.parameter?._value;

  if (contractAddress !== TRON_USDT_CONTRACT) {
    return { amount: "0", confirmations: Number(data.confirmations) || 0, valid: false, error: "Unsupported TRC20 contract (expected USDT)" };
  }
  if (!/^transfer(\(|$)/i.test(methodName)) {
    return { amount: "0", confirmations: Number(data.confirmations) || 0, valid: false, error: "Transaction is not a TRC20 transfer" };
  }
  if (!recipient || recipient !== address) {
    return { amount: "0", confirmations: Number(data.confirmations) || 0, valid: false, error: "Wrong recipient address" };
  }
  if (typeof value !== "string" || !/^\d+$/.test(value) || BigInt(value) <= 0n) {
    return { amount: "0", confirmations: Number(data.confirmations) || 0, valid: false, error: "Invalid transfer amount" };
  }

  return { amount: value, confirmations: Number(data.confirmations) || 0, valid: true };
}

interface SolanaTokenBalance {
  accountIndex: number;
  mint: string;
  owner?: string;
  uiTokenAmount?: {
    amount?: string;
    decimals?: number;
  };
}

export async function validateSolanaTx(
  config: BidConfig,
  address: string,
  signature: string,
): Promise<TxValidationResult> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (config.SOLANA_RPC_TOKEN) {
    headers["Authorization"] = `Bearer ${config.SOLANA_RPC_TOKEN}`;
  }

  const txResponse = await fetch(config.SOLANA_RPC_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getTransaction",
      params: [signature, { commitment: "finalized", maxSupportedTransactionVersion: 0 }],
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!txResponse.ok) {
    return { amount: "0", confirmations: 0, valid: false, retryable: true, error: "RPC error" };
  }

  const txData = await txResponse.json();
  if (txData.error) {
    return { amount: "0", confirmations: 0, valid: false, retryable: true, error: "RPC error" };
  }
  if (!txData.result) {
    // Transaction may still be confirming/finalizing
    return { amount: "0", confirmations: 0, valid: true, retryable: true };
  }

  if (txData.result.meta?.err !== null && txData.result.meta?.err !== undefined) {
    return { amount: "0", confirmations: 0, valid: false, error: "Transaction execution failed on-chain" };
  }

  const slotResponse = await fetch(config.SOLANA_RPC_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "getSlot", params: [{ commitment: "finalized" }] }),
    signal: AbortSignal.timeout(10000),
  });

  if (!slotResponse.ok) {
    return { amount: "0", confirmations: 0, valid: false, retryable: true, error: "RPC slot query failed" };
  }

  const slotData = await slotResponse.json();
  const currentSlot = Number(slotData.result) || 0;
  const txSlot = Number(txData.result.slot) || 0;
  const confirmations = currentSlot >= txSlot && txSlot > 0 ? currentSlot - txSlot + 1 : 0;

  const preBalances: SolanaTokenBalance[] = txData.result.meta?.preTokenBalances || [];
  const postBalances: SolanaTokenBalance[] = txData.result.meta?.postTokenBalances || [];

  const preByIndex = new Map<number, bigint>();
  for (const b of preBalances) {
    if (b.mint === SOLANA_USDC_MINT && b.owner === address && b.uiTokenAmount?.amount && /^\d+$/.test(b.uiTokenAmount.amount)) {
      preByIndex.set(b.accountIndex, BigInt(b.uiTokenAmount.amount));
    }
  }

  let delta = 0n;
  for (const b of postBalances) {
    if (b.mint === SOLANA_USDC_MINT && b.owner === address && b.uiTokenAmount?.amount && /^\d+$/.test(b.uiTokenAmount.amount)) {
      const postAmt = BigInt(b.uiTokenAmount.amount);
      const preAmt = preByIndex.get(b.accountIndex) ?? 0n;
      if (postAmt > preAmt) {
        delta += postAmt - preAmt;
      }
    }
  }

  if (delta <= 0n) {
    return { amount: "0", confirmations, valid: false, error: "No positive USDC transfer to deposit address" };
  }

  return { amount: delta.toString(), confirmations, valid: true };
}

export async function validateBitcoinTx(
  config: BidConfig,
  address: string,
  txHash: string,
  btcPriceUsd: number,
): Promise<TxValidationResult> {
  if (!Number.isFinite(btcPriceUsd) || btcPriceUsd <= 0) {
    return { amount: "0", amountUsd: 0, confirmations: 0, valid: false, retryable: true, error: "BTC price unavailable" };
  }

  const txUrl = `${config.BITCOIN_EXPLORER_URL}/tx/${encodeURIComponent(txHash)}`;
  const txResponse = await fetch(txUrl, { signal: AbortSignal.timeout(10000) });

  if (txResponse.status === 404) {
    return { amount: "0", amountUsd: 0, confirmations: 0, valid: true, retryable: true };
  }
  if (!txResponse.ok) {
    return { amount: "0", amountUsd: 0, confirmations: 0, valid: false, retryable: true, error: "Bitcoin explorer API error" };
  }

  const txData = await txResponse.json();

  const matchingOutputs = Array.isArray(txData.vout)
    ? txData.vout.filter((o: { scriptpubkey_address?: string; value?: number }) => o.scriptpubkey_address === address && typeof o.value === "number" && o.value > 0)
    : [];

  if (matchingOutputs.length === 0) {
    return { amount: "0", amountUsd: 0, confirmations: 0, valid: false, error: "No payment to deposit address" };
  }

  const satoshis = matchingOutputs.reduce((sum: number, o: { value: number }) => sum + o.value, 0);
  const btc = satoshis / 100_000_000;
  const amountUsd = btc * btcPriceUsd;

  if (!txData.status?.confirmed) {
    return { amount: String(satoshis), amountUsd, confirmations: 0, valid: true, retryable: true };
  }

  const tipResponse = await fetch(`${config.BITCOIN_EXPLORER_URL}/blocks/tip/height`, {
    signal: AbortSignal.timeout(10000),
  });
  if (!tipResponse.ok) {
    return { amount: String(satoshis), amountUsd, confirmations: 0, valid: false, retryable: true, error: "Bitcoin tip height unavailable" };
  }
  const tipHeight = Number(await tipResponse.json());
  const blockHeight = Number(txData.status.block_height);
  if (!Number.isFinite(tipHeight) || !Number.isFinite(blockHeight)) {
    return { amount: String(satoshis), amountUsd, confirmations: 0, valid: false, retryable: true, error: "Invalid block height" };
  }
  const confirmations = Math.max(0, tipHeight - blockHeight + 1);

  return { amount: String(satoshis), amountUsd, confirmations, valid: true };
}
